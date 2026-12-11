/* fakegame.c: a stand-in game for the end-to-end test of agent.js.
 *
 * It loads a real Lua 5.4 library (liblua5.4.so.0), runs a Lua "game" script, and then loops the
 * way the Last Z client does: many lua_pcallk calls per second from the host, and replies from
 * the "server" delivered by calling GameMain.Protocal(cmd, data) through lua_pcallk with two
 * arguments. The Frida agent hooks lua_pcallk in this process exactly as it would in Survival.exe.
 * Build: cc -O1 -o fakegame fakegame.c -ldl
 * Run:   ./fakegame game.lua
 */
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

typedef struct lua_State lua_State;
typedef lua_State *(*newstate_t)(void);
typedef void (*openlibs_t)(lua_State *);
typedef int (*loadfilex_t)(lua_State *, const char *, const char *);
typedef int (*pcallk_t)(lua_State *, int, int, int, intptr_t, void *);
typedef int (*getglobal_t)(lua_State *, const char *);
typedef int (*getfield_t)(lua_State *, int, const char *);
typedef void (*settop_t)(lua_State *, int);
typedef int (*gettop_t)(lua_State *);
typedef int (*type_t)(lua_State *, int);
typedef void (*rotate_t)(lua_State *, int, int);
typedef const char *(*tolstring_t)(lua_State *, int, size_t *);

int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: fakegame game.lua\n"); return 2; }
  void *lib = dlopen("liblua5.4.so.0", RTLD_NOW | RTLD_GLOBAL);
  if (!lib) { fprintf(stderr, "%s\n", dlerror()); return 1; }
  newstate_t newstate = (newstate_t)dlsym(lib, "luaL_newstate");
  openlibs_t openlibs = (openlibs_t)dlsym(lib, "luaL_openlibs");
  loadfilex_t loadfilex = (loadfilex_t)dlsym(lib, "luaL_loadfilex");
  pcallk_t pcallk = (pcallk_t)dlsym(lib, "lua_pcallk");
  getglobal_t getglobal = (getglobal_t)dlsym(lib, "lua_getglobal");
  getfield_t getfield = (getfield_t)dlsym(lib, "lua_getfield");
  settop_t settop = (settop_t)dlsym(lib, "lua_settop");
  gettop_t gettop = (gettop_t)dlsym(lib, "lua_gettop");
  type_t ltype = (type_t)dlsym(lib, "lua_type");
  rotate_t rotate = (rotate_t)dlsym(lib, "lua_rotate");
  tolstring_t tolstring = (tolstring_t)dlsym(lib, "lua_tolstring");

  lua_State *L = newstate();
  openlibs(L);
  if (loadfilex(L, argv[1], NULL) != 0 || pcallk(L, 0, 0, 0, 0, NULL) != 0) {
    fprintf(stderr, "game script: %s\n", tolstring(L, -1, NULL));
    return 1;
  }
  printf("ready\n");
  fflush(stdout);
  for (;;) {
    /* a frame: GameTick() */
    getglobal(L, "GameTick");
    if (pcallk(L, 0, 0, 0, 0, NULL) != 0) { fprintf(stderr, "tick: %s\n", tolstring(L, -1, NULL)); settop(L, 0); }
    /* server replies: NextReply() returns cmd, data or nothing */
    for (;;) {
      getglobal(L, "NextReply");
      pcallk(L, 0, 2, 0, 0, NULL);
      if (ltype(L, -2) != 4) { settop(L, 0); break; } /* no reply waiting */
      /* stack: cmd data -> Protocal cmd data */
      getglobal(L, "GameMain");
      getfield(L, -1, "Protocal");
      rotate(L, -2, -1);  /* drop GameMain under the function */
      settop(L, -2);
      rotate(L, 1, 1);    /* move the function under cmd and data */
      if (pcallk(L, 2, 0, 0, 0, NULL) != 0) fprintf(stderr, "handler: %s\n", tolstring(L, -1, NULL));
      settop(L, 0);
    }
    usleep(5000);
  }
}
