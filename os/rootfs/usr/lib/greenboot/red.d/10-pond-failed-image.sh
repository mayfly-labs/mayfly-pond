#!/bin/sh
# greenboot runs this when a boot fails its health check: the Pond writes down which image it was, and never switches to it again.
exec /usr/bin/node-24 /usr/lib/pond/failed-image.mts record
