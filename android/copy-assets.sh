#!/bin/sh
# copy the web game into the Android shell before building
set -e
cd "$(dirname "$0")"
rm -rf app/src/main/assets
mkdir -p app/src/main/assets
cp ../index.html app/src/main/assets/
cp -r ../src app/src/main/assets/src
cp -r ../vendor app/src/main/assets/vendor
echo "assets copied"
