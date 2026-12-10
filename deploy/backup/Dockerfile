# Backup and restore tools (T8.2, ADR-053). Built on the VPS by `docker compose build backup` (no registry needed).
# - pg_dump / pg_restore: from the SAME pinned Postgres 17 image as the database, so the versions always match
#   (the Postgres packages are held: the security upgrade below must not move them).
# - age: encryption (Debian package). The server holds only the PUBLIC key; the private key stays offline.
# - rclone: upload to any S3-compatible bucket. Copied from the official image, pinned by digest (Debian's 1.60 is
#   from 2022 and its old Go runtime fails the image scan).
FROM rclone/rclone:1.76.0@sha256:7cbeec24a44f206067597c0368be4de90ae19a64d5113c7d1938bd737a81e466 AS rclone

FROM postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7
RUN apt-get update \
  && apt-get install -y --no-install-recommends age \
  && apt-mark hold $(dpkg -l 'postgresql*' 'libpq*' | awk '/^ii/ {print $2}') \
  && apt-get -y upgrade \
  && rm -rf /var/lib/apt/lists/*
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY --chmod=0755 backup.sh restore.sh /usr/local/bin/
# /backups becomes the named volume: a new volume copies this owner, so the postgres user can write there.
RUN mkdir -p /backups && chown postgres:postgres /backups
# The root file system is read-only: rclone reads an empty config (all settings come from env) and caches in /tmp.
RUN touch /etc/rclone.conf
ENV RCLONE_CONFIG=/etc/rclone.conf RCLONE_CACHE_DIR=/tmp/rclone-cache
USER postgres
ENTRYPOINT []
CMD ["backup.sh"]
