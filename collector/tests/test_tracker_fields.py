import base64
import copy
import random

import pytest

from pow_collector.collect import Collection, Options, fetch_rankings, run_collection
from pow_collector.config import load_config
from pow_collector.normalize import normalize_profile, build_snapshot
from pow_collector.store import Store, read_json
from pow_collector.timeutil import utc_now, iso
from pow_collector.tracker_fields import build_territory, public_player_board
from .helpers import AID, cfg, no_sleep
from .test_pipeline import game


def vint(n):
    out = bytearray()
    while n > 127:
        out.append((n & 127) | 128)
        n >>= 7
    return bytes(out) + bytes([n])


def fld(n, v):
    if isinstance(v, str):
        v = v.encode('utf8')
    return vint(n*8+2)+vint(len(v))+v if isinstance(v, bytes) else vint(n*8)+vint(v)


def territory_reply(server=713):
    # Descriptor field 3 is spelled allainceId in the client (not ownerAllianceId=14).
    city = fld(1, 54)+fld(2, 'P0W')+fld(3, AID)+fld(5, 'POW Ł')+fld(11, 1)+fld(13, server)
    empty = fld(1, 99)+fld(11, 1)
    return {'serverId':server,'content':base64.b64encode(fld(1,city)+fld(1,empty)).decode()}


def board_row(**kw):
    return dict({'uid':'12345','name':'Example','serverId':713,'rank':1,'power':900,
                 'armyKill':3,'level':35,'heroId':5001,'moodStr':'never export'}, **kw)


def test_profile_fields_do_not_invent_presence_or_conflate_hq_with_player_level():
    p=normalize_profile({'level':1,'baseLevel':35,'countryflag':'CA','notShowVip':1,
                         'vipLevel':18,'monthCardEndTime':1798596000},'2026-12-12T07:00:00Z')
    assert p['hq']==35 and p['nation']=='CA'
    # A hidden VIP level and the paid pass end date are private: neither is stored anywhere.
    assert p['vipHidden'] is True and p['vip'] is None
    assert '1798596000' not in str(p) and 'apocaAid' not in str(p) and 'monthCard' not in str(p)
    assert normalize_profile({'notShowVip':0,'vipLevel':7},'t')['vip']==7
    assert 'lastSeen' not in p and 'playerLevel' not in p
    missing=normalize_profile({},'t')
    assert missing['vipHidden'] is None


@pytest.mark.parametrize('field',['power','armyKill','level'])
def test_public_boards_keep_only_verified_fields(field):
    d=public_player_board({'serverRanking':[board_row()]},713,field,field=='power')
    assert d['coverage']=='top-1' and d['value']==field
    assert 'moodStr' not in str(d)
    assert d['serverRanking'][0][field]==board_row()[field]


@pytest.mark.parametrize('rows',[[board_row(serverId=864)],[board_row(rank=True)],
    [board_row(power=-1)],[board_row(),board_row()],[],[board_row(heroId=None)]])
def test_board_scope_bad_rows_and_missing_hero_rejected(rows):
    with pytest.raises(ValueError):
        public_player_board({'serverRanking':rows},713,'power',True)


def test_territory_schema_unicode_and_empty_city():
    d=build_territory(territory_reply(),713,utc_now())
    assert d['cities'][0]['allianceId']==AID and d['cities'][0]['name']=='POW Ł'
    assert 'allianceId' not in d['cities'][1] and d['validation']['ok']


@pytest.mark.parametrize('data',[territory_reply(864),{'serverId':713,'content':'!'},
    {'serverId':713,'content':base64.b64encode(b'\x0a\xff').decode()},
    dict(territory_reply(),errorCode=42),
    {'serverId':713,'content':base64.b64encode(fld(1,fld(1,1)+fld(3,AID)+fld(13,864))).decode()}])
def test_bad_territory_is_rejected(data):
    with pytest.raises(ValueError):
        build_territory(data,713,utc_now())


def test_bad_or_partial_reads_preserve_good_data(tmp_path):
    st=Store(tmp_path)
    old={'cmd':'a','receivedAt':'2026-12-11T07:00:00Z','data':{'power':4}}
    st.save_rankings({'a':old,'b':old},{})
    st.save_rankings({'a':dict(old,receivedAt='2026-12-12T07:00:00Z')},{'b':'failed'})
    assert read_json(st.rankings_dir/'latest.json')['boards']['b']==old
    doc=build_territory(territory_reply(),713,utc_now())
    st.save_territories({713:doc})
    path=tmp_path/'territory/server713.json'
    before=path.read_bytes()
    assert st.save_territories({713:dict(doc,validation={'ok':False})})==[]
    assert path.read_bytes()==before


def test_new_daily_reads_share_territory_and_keep_pacing_and_limits():
    from .test_alliances import game as two_game
    c=cfg(multi=True)
    c['territory']['enabled']=True
    c['rankings']=[b for b in c['rankings'] if b.get('kind')=='players']
    g=two_game()
    g.handlers['kill.rank']=lambda a:[('kill.rank',{'serverRanking':[board_row()]})]
    g.handlers['rank.get.by.range']=lambda a:[('rank.get.by.range',{'serverRanking':[board_row()]})]
    g.handlers['world.get.alliance.city.info']=lambda a:[('world.get.alliance.city.info',territory_reply())]
    order=[]
    real=g.request
    g.request=lambda spec:(order.append('request'),real(spec))[1]
    col=run_collection(g,c,Options(profiles=False),sleep=lambda s:order.append(s),rng=random.Random(5))
    assert len(col.rankings)==4 and len(col.territories)==1
    assert sum(cmd=='world.get.alliance.city.info' for cmd,_ in g.sent)==1
    assert all(not(a==b=='request') for a,b in zip(order,order[1:]))
    assert all(4<=n<=12 for n in order if n!='request')
    assert c['profiles']['max_per_run']==20 and c['profiles']['refresh_after_hours']==120
    assert c['profiles']['stop_after_misses']==5


def test_new_boards_stop_after_error_without_accepting_error_payload():
    c=cfg()
    c['rankings']=[b for b in c['rankings'] if b.get('kind')=='players']
    g=game()
    g.handlers['kill.rank']=lambda a:[('kill.rank',{'errorCode':99,'serverRanking':[board_row()]})]
    col=Collection(started_at=utc_now())
    fetch_rankings(g,c,col,sleep=no_sleep)
    assert len(g.sent)==1 and not col.rankings and col.ranking_errors


def test_failed_profile_keeps_previous_good_profile():
    c=cfg()
    first=run_collection(game(),c,Options(rankings=False),sleep=no_sleep)
    old=build_snapshot(first,c,'test')
    g=game()
    g.handlers['get.new.user.info']=lambda a:[('get.new.user.info',{'uid':a[0],'errorCode':99})]
    col=run_collection(g,c,Options(rankings=False,all_profiles=True,previous={'p0w':old}),sleep=no_sleep)
    current=build_snapshot(col,c,'test',old)
    assert [m['profile'] for m in current['members']]==[m['profile'] for m in old['members']]


def test_profile_without_power_is_skipped_and_the_rest_continue():
    c=cfg()
    first=run_collection(game(),c,Options(rankings=False),sleep=no_sleep)
    old=build_snapshot(first,c,'test')
    g=game()
    good=g.handlers['get.new.user.info']
    bad_uid=old['members'][0]['uid']
    def handler(a):
        if a[0]==bad_uid:
            return [('get.new.user.info',{'uid':a[0]})]
        return good(a)
    g.handlers['get.new.user.info']=handler
    col=run_collection(g,c,Options(rankings=False,all_profiles=True,previous={'p0w':old}),sleep=no_sleep)
    asked=[s for s in g.sent if s[0]=='get.new.user.info' or 'get.new.user.info' in str(s)]
    assert len(asked)==len(old['members'])
    current=build_snapshot(col,c,'test',old)
    by_uid={m['uid']:m for m in current['members']}
    old_by_uid={m['uid']:m for m in old['members']}
    assert by_uid[bad_uid]['profile']==old_by_uid[bad_uid]['profile']
    assert all(uid in col.alliances['p0w'].profiles for uid in by_uid if uid!=bad_uid)


def test_profiles_saved_before_the_privacy_change_are_cleaned_when_carried_forward():
    from pow_collector.normalize import private_scrubbed
    old={'vip':18,'apocaAidExpiresAt':'2026-12-30T02:00:00Z','apocaAidEndTimeRaw':1798596000,
         'extra':{'monthCardEndTime':1798596000,'notShowVip':1,'battleWin':4}}
    p=private_scrubbed(old)
    assert p['vip'] is None and p['vipHidden'] is True and p['extra']=={'notShowVip':1,'battleWin':4}
    assert 'apocaAid' not in str(p) and '1798596000' not in str(p)
    assert old['vip']==18  # the stored copy itself is not changed in place
    assert private_scrubbed({'vip':3,'extra':{'notShowVip':0}})['vip']==3


def test_member_list_does_not_keep_the_paid_pass_date():
    from pow_collector.normalize import normalize_member
    m=normalize_member({'uid':'1','name':'A','power':5,'monthCardEndTime':1798596000,'sex':0},713)
    assert 'monthCardEndTime' not in m['extra'] and m['extra']=={'sex':0}
