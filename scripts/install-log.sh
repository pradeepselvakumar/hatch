# Sourced by the extracted installer and embedded in the download installer.
start_install_log() {
  if ! command -v tee >/dev/null || ! install_log_dir=$(mktemp -d "${TMPDIR:-/tmp}/hatch-log.XXXXXXXX"); then
    echo 'Cannot save the installation log. Please save any terminal errors.' >&2
    return
  fi
  install_log_file="$install_log_dir/$1-Install-$(date +%Y%m%d-%H%M%S)-$$.log"
  (umask 077; : > "$install_log_file")
  [[ -t 1 ]] && export HATCH_INSTALL_TERMINAL=1
  exec 7>&1 8>&2
  exec > >(tee -a "$install_log_file" >&7; : > "$install_log_dir/out") \
      2> >(tee -a "$install_log_file" >&8; : > "$install_log_dir/err")
  trap 'finish_install_log "$?"' EXIT
}

finish_install_log() {
  local desktop="$HOME/Desktop" dir destination attempt
  if [[ "$1" != 0 && "$1" != 130 ]]; then echo "Installer exit code: $1"; fi
  exec 1>&7 2>&8 7>&- 8>&-
  # Bash 3.2 cannot wait on process substitution PIDs. Drain both streams
  # before moving across volumes, without hanging on inherited descriptors.
  for ((attempt=0; attempt<100; attempt++)); do
    [[ -f "$install_log_dir/out" && -f "$install_log_dir/err" ]] && break
    sleep 0.02
  done
  rm -f -- "$install_log_dir/out" "$install_log_dir/err"
  if [[ ( "$1" == 0 || "$1" == 130 ) && "${install_issues:-0}" == 0 ]]; then
    rm -f -- "$install_log_file" || echo "Could not remove temporary installation log: $install_log_file" >&2
    rmdir "$install_log_dir" 2>/dev/null || true
    return
  fi
  if command -v xdg-user-dir >/dev/null; then
    desktop="$(xdg-user-dir DESKTOP 2>/dev/null || printf '%s' "$desktop")"
  fi
  for dir in "$desktop" "$HOME"; do
    [[ -d "$dir" ]] || continue
    destination="$dir/${install_log_file##*/}"
    if mv -n -- "$install_log_file" "$destination" 2>/dev/null && [[ ! -e "$install_log_file" ]]; then
      install_log_file="$destination"
      rmdir "$install_log_dir" 2>/dev/null || true
      break
    fi
  done
  echo "Please email the installation log to your instructor."
  echo "Review the log for private information before attaching it."
  echo "$install_log_file"
}
