# 0005 Prefixed, time-ordered ids

`<prefix>_<lowercase ULID>`. Prefixes: `flt_ shp_ msg_ dlv_ evt_ lse_ crd_ opr_ ses_ lbl_ lbv_ rfs_ req_ mtg_ sch_ dky_ cap_ med_`. Implemented in `common/src/ids`, no dependency. Names are the human handle, ids the stable reference.

Why: Readable in logs and prompts; sorts as text by creation time.

Rejected: UUID, UUIDv7 hex, TypeID.
