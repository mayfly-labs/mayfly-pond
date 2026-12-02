# Not part of the Pond: vm/update-check.sh builds two Ponds from the one under test, to switch a VM between. KIND=good differs from it
# in a file that says which it is. KIND=bad fails its health check too, as a release that broke Podman or Mayfly would.
ARG BASE=localhost/pond
FROM ${BASE}
ARG KIND
RUN echo "$KIND" >/usr/lib/pond-test-kind \
    && if [ "$KIND" = bad ]; then \
         printf '#!/bin/sh\necho "This image fails its health check, as a test"\nexit 1\n' >/usr/lib/greenboot/check/required.d/20-pond-test.sh \
         && chmod 755 /usr/lib/greenboot/check/required.d/20-pond-test.sh; \
       fi
