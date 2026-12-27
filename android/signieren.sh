#!/bin/sh
# Signiert die im Workflow gebaute App. Der Schlüssel muss immer derselbe sein, sonst lehnt
# Android Updates ab. Aufruf: signieren.sh app-release-unsigned.apk schluessel.jks passwortdatei ziel.apk
set -e
apksigner sign --ks "$2" --ks-pass "file:$3" --out "$4" "$1"
apksigner verify --print-certs "$4"
