# bash kv.sh NAME : Vertragsmodell dreifach ohne die Prüfdokumente, zusammengelegt mit festen Rechnungsköpfen; Summe über Stapel und Kontrolle
for t in s0 s1 kontrolle; do for s in 0 1 2; do python3 train.py falte /tmp/h_${t}_$s.js $s $t >/dev/null & [ $s = 1 ] && wait; done; wait; python3 team.py /tmp/h_$t.js /tmp/h_${t}_0.js /tmp/h_${t}_1.js /tmp/h_${t}_2.js; done
for t in s0 s1 kontrolle; do echo $t; bash mess.sh /tmp/h_$t.js $t | grep -E "lauf|kuend|verl"; done
