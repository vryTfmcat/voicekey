#!/bin/zsh
set -e
cd -- "${0:A:h}"
python3 -B launch.py --stop
