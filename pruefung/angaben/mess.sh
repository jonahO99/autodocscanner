# bash mess.sh GEW TEST : misst nur die Dokumente, die beim Training fehlten
G=$1; case $2 in kontrolle) GEW=$G node wert.js kontrolle/loesungen.json /tmp/ko3/T,/tmp/ko3/g;; s0) GEW=$G NUR='[02468]\.pdf' node wert.js /tmp/ueb/loesungen.json /tmp/o3/T,/tmp/o3/g;; s1) GEW=$G NUR='[13579]\.pdf' node wert.js /tmp/ueb/loesungen.json /tmp/o3/T,/tmp/o3/g;; esac
