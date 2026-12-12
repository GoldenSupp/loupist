#include <node_api.h>
#include <stdint.h>
#include <stdlib.h>

extern void *knowledge_new(void);
extern char *knowledge_dispatch(void *owner, const uint8_t *bytes, size_t length,
                                int32_t *revoked);
extern void knowledge_free(char *output);
extern void knowledge_destroy(void *owner);

static napi_value unavailable(napi_env env) {
  napi_throw_error(env, NULL, "unavailable");
  return NULL;
}

static napi_value dispatch(napi_env env, napi_callback_info info) {
  napi_value args[3], result;
  size_t argc = 3, length = 0, copied = 0;
  void *owner;
  if (napi_get_cb_info(env, info, &argc, args, NULL, &owner) != napi_ok ||
      (argc != 1 && argc != 2) ||
      napi_get_value_string_utf8(env, args[0], NULL, 0, &length) != napi_ok ||
      length > 128 * 1024) {
    return unavailable(env);
  }

  char *input = malloc(length + 1);
  if (!input) return unavailable(env);
  napi_status status = napi_get_value_string_utf8(env, args[0], input, length + 1, &copied);
  if (status != napi_ok || copied != length) {
    free(input);
    return unavailable(env);
  }
  void *revoked = NULL;
  if (argc == 2) {
    napi_typedarray_type type;
    napi_value backing;
    size_t words, offset;
    bool ordinary;
    if (napi_get_typedarray_info(env, args[1], &type, &words, &revoked, &backing, &offset) != napi_ok ||
        type != napi_int32_array || words != 1 || offset != 0 || !revoked ||
        (uintptr_t)revoked % _Alignof(int32_t) != 0 ||
        napi_is_arraybuffer(env, backing, &ordinary) != napi_ok || ordinary) {
      free(input);
      return unavailable(env);
    }
  }
  char *output = knowledge_dispatch(owner, (const uint8_t *)input, length, revoked);
  free(input);
  if (!output) return unavailable(env);
  status = napi_create_string_utf8(env, output, NAPI_AUTO_LENGTH, &result);
  knowledge_free(output);
  return status == napi_ok ? result : unavailable(env);
}

NAPI_MODULE_INIT() {
  void *owner = knowledge_new();
  if (napi_add_env_cleanup_hook(env, knowledge_destroy, owner) != napi_ok) {
    knowledge_destroy(owner);
    return unavailable(env);
  }
  napi_value fn;
  if (napi_create_function(env, "dispatch", NAPI_AUTO_LENGTH, dispatch, owner, &fn) != napi_ok ||
      napi_set_named_property(env, exports, "knowledgeV1", fn) != napi_ok) {
    return unavailable(env);
  }
  return exports;
}
