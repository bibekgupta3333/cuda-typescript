#include "native_error.h"

namespace metal_addon {

namespace {

std::string Utf8(NSString* text) {
  const char* utf8 = text.UTF8String;
  return utf8 != nullptr ? std::string(utf8) : std::string();
}

}  // namespace

Napi::Error MakeError(Napi::Env env, const char* api, const char* code, const std::string& message) {
  Napi::Error error = Napi::Error::New(env, std::string(api) + ": " + message);
  error.Set("api", Napi::String::New(env, api));
  error.Set("code", Napi::String::New(env, code));
  return error;
}

Napi::Error MakeNSError(Napi::Env env, const char* api, NSError* nsError) {
  Napi::Error error = Napi::Error::New(env, std::string(api) + ": " + Utf8(nsError.localizedDescription));
  error.Set("api", Napi::String::New(env, api));
  error.Set("code", Napi::Number::New(env, static_cast<double>(nsError.code)));
  error.Set("domain", Napi::String::New(env, Utf8(nsError.domain)));
  return error;
}

Napi::Value ThrowError(Napi::Env env, const char* api, const char* code, const std::string& message) {
  MakeError(env, api, code, message).ThrowAsJavaScriptException();
  return env.Undefined();
}

Napi::Value ThrowNSError(Napi::Env env, const char* api, NSError* nsError) {
  if (nsError == nil) return ThrowError(env, api, kNilResult, "returned nil without an NSError");
  MakeNSError(env, api, nsError).ThrowAsJavaScriptException();
  return env.Undefined();
}

Napi::Value ThrowNSException(Napi::Env env, const char* api, NSException* exception) {
  // An exception may be pending already if the throw happened after a failed N-API call.
  if (env.IsExceptionPending()) return env.Undefined();
  Napi::Error error =
      MakeError(env, api, kObjcException, Utf8(exception.name) + ": " + Utf8(exception.reason));
  error.Set("domain", Napi::String::New(env, Utf8(exception.name)));
  error.ThrowAsJavaScriptException();
  return env.Undefined();
}

}  // namespace metal_addon
