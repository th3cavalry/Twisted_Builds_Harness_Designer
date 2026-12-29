# Web build notes (Harness Designer 0.1.3, commit 29a4e67)
Tools: Emscripten 3.1.58 and desktop Qt 6.8.3 (conda-forge), qtbase source tag v6.8.3.
The browser changes are on the `web` branch (upload, download, startup).

Qt:
  configure -platform wasm-emscripten -qt-host-path <desktop Qt>
    -device-option QT_EMSCRIPTEN_ASYNCIFY=1 -static -release
    -prefix <install dir> -nomake examples -nomake tests
App (qt-cmake from the install dir):
  -DCMAKE_BUILD_TYPE=MinSizeRel -DBUILD_TESTING=OFF
  -DQT_HOST_PATH=<desktop Qt> -DCMAKE_CXX_FLAGS=-fexceptions
  -DCMAKE_EXE_LINKER_FLAGS="-fexceptions -sASYNCIFY -Oz -sASYNCIFY_STACK_SIZE=1048576"
(With conda's Qt layout, also set QT_HOST_PATH_CMAKE_DIR and Qt6LinguistTools_DIR.)

Then shrink the .wasm (Cloudflare static files are limited to 25 MiB):
  wasm-opt -Oz --strip-debug --strip-producers --enable-bulk-memory --enable-sign-ext
    --enable-mutable-globals --enable-nontrapping-float-to-int in.wasm -o out.wasm

The published folder holds web/index.html, web/account.js, LICENSE (as LICENSE.txt), qtloader.js,
twisted-harness-designer.js and the shrunk .wasm.
