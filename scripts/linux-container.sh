#!/bin/bash
# Environnement Fedora autonome, sans installation de paquets sur l'hôte.
set -euo pipefail
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
IMAGE=localhost/webi-fedora:45
ACTION=${1:-run}
if (( $# )); then shift; fi
case "$ACTION" in
  image)
    exec podman build -t "$IMAGE" -f "$ROOT/scripts/Containerfile.fedora" "$ROOT"
    ;;
  build|test|cargo|run) ;;
  *) printf 'Usage: %s {image|build|test|cargo|run} [arguments...]\n' "$0" >&2; exit 2 ;;
esac
if ! podman image exists "$IMAGE"; then
  printf 'Créez d’abord l’environnement avec : %s image\n' "$0" >&2
  exit 1
fi
mkdir -p "$HOME/.cache/webi/cargo"
ARGS=(run --rm --userns=keep-id --security-opt label=disable
  -e "HOME=$HOME" -e "CARGO_HOME=$HOME/.cache/webi/cargo"
  -v "$HOME:$HOME:rw" -w "$ROOT")
case "$ACTION" in
  build) exec podman "${ARGS[@]}" "$IMAGE" cargo build --release --locked -j 2 "$@" ;;
  test) exec podman "${ARGS[@]}" "$IMAGE" bash -c 'cargo test --release --all-targets --locked -j 2 && npm ci --ignore-scripts && npm test && npm --prefix demo/pixelPefect run check && npm --prefix demo/pixelPefect test && npm --prefix demo/bitstudio run check && npm --prefix demo/bitstudio test' ;;
  cargo) exec podman "${ARGS[@]}" "$IMAGE" cargo "$@" ;;
esac
if [[ ! -x "$ROOT/target/release/webdesk" ]]; then
  printf 'Binaire absent. Compilez avec : %s build\n' "$0" >&2
  exit 1
fi
RUNTIME=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
ARGS+=(--shm-size=256m -e "XDG_RUNTIME_DIR=$RUNTIME" -v "$RUNTIME:$RUNTIME:rw")
for VAR in WAYLAND_DISPLAY DISPLAY DBUS_SESSION_BUS_ADDRESS XAUTHORITY XDG_CURRENT_DESKTOP; do
  if [[ -n ${!VAR:-} ]]; then ARGS+=(-e "$VAR=${!VAR}"); fi
done
if [[ -n ${WAYLAND_DISPLAY:-} && -S "$RUNTIME/$WAYLAND_DISPLAY" ]]; then
  ARGS+=(-e GDK_BACKEND=wayland)
else
  ARGS+=(-e GDK_BACKEND=x11 -v /tmp/.X11-unix:/tmp/.X11-unix:ro)
fi
if [[ -e /dev/dri/renderD128 ]]; then
  ARGS+=(--device /dev/dri/renderD128 --group-add keep-groups)
fi
exec podman "${ARGS[@]}" "$IMAGE" "$ROOT/target/release/webdesk" "$@"
