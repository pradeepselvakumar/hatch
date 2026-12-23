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
      install_log_file="$file"
      exec > >(tee -a "$file") 2> >(tee -a "$file" >&2)
      trap 'finish_install_log "$?"' EXIT
      return
    fi
  done
  echo 'Cannot save the installation log. Please save any terminal errors.' >&2
}

finish_install_log() {
  if [[ ( "$1" == 0 || "$1" == 130 ) && "${install_issues:-0}" == 0 ]]; then
    rm -f -- "$install_log_file" || echo "Could not remove temporary installation log: $install_log_file" >&2
    return
  fi
  if [[ "$1" != 0 ]]; then echo "Installer exit code: $1"; fi
  echo "Please email the installation log to your instructor."
  echo "Review the log for private information before attaching it."
  echo "$install_log_file"
}
