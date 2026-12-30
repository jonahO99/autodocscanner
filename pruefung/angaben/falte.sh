# bash falte.sh TEST SEED : Vertragsmodell und Rechnungsmodell ohne die Testdokumente -> /tmp/f_TEST_SEED.js
python3 train.py falte /tmp/fv_$1_$2.js $2 $1 > /tmp/fv_$1_$2.log 2>&1 && python3 train_re.py $1 $2 /tmp/fv_$1_$2.js /tmp/f_$1_$2.js /tmp/rx?.jsonl /tmp/ve?.jsonl /tmp/re_s.jsonl /tmp/ve_s.jsonl /tmp/re_k.jsonl /tmp/ve_k.jsonl > /tmp/f_$1_$2.log 2>&1
