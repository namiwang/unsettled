# Save migration fixtures

`v*.snapshot.json` are committed old-schema save payload fixtures for the
Phase 6.2 migration gate. Each file stores:

- the old save header,
- the compressed serialized payload bytes,
- the full framed save bytes used by `deserializeSnapshotSave`, and
- the replay tick count for the migration smoke.

The migration test reads these bytes from disk. It must not call the current
save serializer to synthesize an old save by spoofing `saveSchemaVersion`.
