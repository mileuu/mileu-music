#!/bin/zsh
# Double-click this file in Finder to start mileu-music and open it in your browser.
cd "$(dirname "$0")"
(sleep 1 && open "http://localhost:4321") &
node server.js
