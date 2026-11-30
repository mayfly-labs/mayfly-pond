# shellcheck shell=sh
# Greets whoever opens a shell on a Pond, once. A Pond has no way in: only a VM's firmware or a container gives one.
if [ -z "${POND_WELCOMED:-}" ] && [ -t 1 ]; then
  case $- in
  *i*)
    cat /usr/lib/pond/welcome.ans
    echo
    export POND_WELCOMED=1
    ;;
  esac
fi
