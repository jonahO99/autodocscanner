(for i in 1 2 3; do (VE=1 node gen_re.js 2000 $((i+$1)) /tmp/v$i.jsonl && node dump_ve.js /tmp/v$i.jsonl > /tmp/ve$i.jsonl 2>/tmp/ve$i.log) & done; wait); head -qn1 /tmp/ve?.log
