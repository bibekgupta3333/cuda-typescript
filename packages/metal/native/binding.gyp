{
  # Built by `pnpm build:native` (scripts/build-native.mjs), macOS only. The file sits in
  # native/ rather than the package root so package managers never run node-gyp
  # implicitly at install time on Linux or Windows.
  "targets": [
    {
      "target_name": "metal_addon",
      "sources": [
        "src/addon.mm",
        "src/completion_channel.mm",
        "src/compile_worker.mm",
        "src/handle_table.mm",
        "src/native_error.mm"
      ],
      "include_dirs": ["<!(node -p \"require('node-addon-api').include_dir\")"],
      # NAPI_DISABLE_CPP_EXCEPTIONS: errors become pending JS exceptions, never C++ throws.
      "defines": ["NAPI_VERSION=8", "NAPI_DISABLE_CPP_EXCEPTIONS"],
      "xcode_settings": {
        "CLANG_ENABLE_OBJC_ARC": "YES",
        "CLANG_CXX_LANGUAGE_STANDARD": "c++20",
        "GCC_ENABLE_CPP_EXCEPTIONS": "NO",
        "MACOSX_DEPLOYMENT_TARGET": "13.0",
        "OTHER_CPLUSPLUSFLAGS": ["-fobjc-arc", "-Wall", "-Wextra", "-Werror"]
      },
      "link_settings": {
        "libraries": ["-framework Metal", "-framework Foundation"]
      }
    }
  ]
}
