# bash re.sh SAAT : 10.000 Rechnungen, Merkmale
(for i in 1 2 3 4; do (node gen_re.js 2500 $((i+$1)) /tmp/g$i.jsonl && node dump_re.js /tmp/g$i.jsonl > /tmp/re$i.jsonl 2>/tmp/re$i.log) & done; wait); head -qn1 /tmp/re?.log
