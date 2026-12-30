# Welche echten Dokumente fehlen beim Training? test: 'kontrolle', 'k', 's0', 's1' (halber Stapel), 'nichts'
def raus(id,src,te):
    if src=='kontrolle':return te=='kontrolle'
    if src=='stapel':return te in('s0','s1') and int(id.split('_')[1])%2==int(te[1])
    return False
