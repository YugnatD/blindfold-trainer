#!/usr/bin/env bash
# Frees a GiiKER cube that is still held by the PC (ghost link after a page reload, failed connection...).
# Drops the link and makes the system forget the device; the cube then starts advertising again and becomes visible.
# Usage: npm run free-cube
set -u
found=0
while read -r _ mac name; do
  case "$name" in
    Gi*|"Mi Smart Magic Cube"*|Hi-*)
      found=1
      echo "Cube $name ($mac): disconnecting and forgetting"
      bluetoothctl disconnect "$mac" >/dev/null 2>&1
      bluetoothctl remove "$mac" >/dev/null 2>&1
      ;;
  esac
done < <(bluetoothctl devices | sed 's/\x1b\[[0-9;]*m//g')
if [ "$found" = 0 ]; then
  echo "No cube known to the system: nothing to free (it is not held by the PC)."
fi
