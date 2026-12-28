#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Apply a verified approved image using the deployment lock and backup rules.
source "$(dirname "$0")/common.sh"
sub deploy --version "${VERSION:?Specify --version SHA}"
