# Sourced by the extracted installer and embedded in the download installer.
start_install_log() {
  local desktop="$HOME/Desktop" dir file
  if command -v xdg-user-dir >/dev/null; then
    desktop="$(xdg-user-dir DESKTOP 2>/dev/null || printf '%s' "$desktop")"
  fi
  if ! command -v tee >/dev/null; then
    echo 'Cannot save the installation log. Please save any terminal errors.' >&2
    return
  fi
  for dir in "$desktop" "$HOME"; do
    [[ -d "$dir" ]] || continue
    file="$dir/$1-Install-$(date +%Y%m%d-%H%M%S)-$$.log"
    if (umask 077; set -C; : > "$file") 2>/dev/null; then
      [[ -t 1 ]] && export HATCH_INSTALL_TERMINAL=1
      export HATCH_INSTALL_LOG="$file"
      exec > >(tee -a "$file") 2> >(tee -a "$file" >&2)
      echo "Installation log: $file"
      trap 'finish_install_log "$?"' EXIT
      return
    fi
  done
  echo 'Cannot save the installation log. Please save any terminal errors.' >&2
}

finish_install_log() {
  if [[ "$1" != 0 ]]; then echo "Installer exit code: $1"; fi
  echo "If you encounter any errors, email the installation log to your instructor."
  echo "Review the log for private information before attaching it."
  echo "$HATCH_INSTALL_LOG"
}
