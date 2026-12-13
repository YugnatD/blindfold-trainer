#!/usr/bin/env bash
# Libère un cube GiiKER resté accroché au PC (lien fantôme après un rechargement de page, connexion ratée...).
# Coupe le lien et fait oublier l'appareil au système ; le cube se remet alors à émettre et redevient visible.
# Usage : npm run free-cube
set -u
found=0
while read -r _ mac name; do
  case "$name" in
    Gi*|"Mi Smart Magic Cube"*|Hi-*)
      found=1
      echo "Cube $name ($mac) : déconnexion et oubli"
      bluetoothctl disconnect "$mac" >/dev/null 2>&1
      bluetoothctl remove "$mac" >/dev/null 2>&1
      ;;
  esac
done < <(bluetoothctl devices | sed 's/\x1b\[[0-9;]*m//g')
if [ "$found" = 0 ]; then
  echo "Aucun cube connu du système : rien à libérer (il n'est pas accroché au PC)."
fi
