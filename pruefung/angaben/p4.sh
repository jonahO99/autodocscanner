# bash p4.sh skript args... : vier Teile gleichzeitig ({} = Teil)
for i in 0 1 2 3; do node "${@//\{\}/$i/4}" & done; wait
