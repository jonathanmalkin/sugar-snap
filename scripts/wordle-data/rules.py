import json,sys
from wordfreq import zipf_frequency as z
W=set(l.strip() for l in open('/usr/share/dict/web2') if l.strip().islower())
def base(st,t): return st and len(st)>=3 and st in W and z(st,'en')>=t
NOT_PLURAL={'chaos','kudos','ethos','atlas','lotus','bonus','focus','oasis','alias','bless','gross'}
NOT_PAST={'breed','creed','bleed','greed','speed','steed','tweed','embed','shred','sheed','naked','sacred','wicked'}
IRREG_PLURAL={'women','geese','teeth','radii','fungi','cacti','lives','wives','loaves','knives','dice'}
def plural(w):
    if w in IRREG_PLURAL: return 'irregular'
    if w in NOT_PLURAL: return None
    if not w.endswith('s') or w.endswith(('ss','us','is')): return None
    c=[w[:-1]]
    if w.endswith('es'): c.append(w[:-2])
    if w.endswith('ies'): c.append(w[:-3]+'y')
    for st in c:
        if base(st,2.5): return st
    return None
IRREG=sorted({'arose','awoke','began','begun','blown','bound','broke','built','chose','dealt','drank','drawn','drove','drunk','dwelt','eaten','flung','froze','given','grown','knelt','meant','risen','shone','shook','slept','slung','smote','spelt','spent','spilt','spoke','stank','stole','stood','stuck','stung','swept','swore','sworn','swung','taken','threw','woken','wound','wrote','strew','strode','snuck','stunk','leapt','leant','slunk','shown','undid','wrung','woven','shorn','slain','borne','trod','rode','sank','sang','shot'})
IRREG=[w for w in IRREG if len(w)==5]
DUAL={'bound','wound','spoke','stole','broke','drunk','spent','given','stuck','borne'}
def past(w):
    if w in NOT_PAST: return None
    if w in IRREG and w not in DUAL: return 'irregular'
    if w.endswith('ed'):
        c=[w[:-2],w[:-1]]
        if w.endswith('ied'): c.append(w[:-3]+'y')
        if w[-3]==w[-4]: c.append(w[:-3])
        for st in c:
            if base(st,3.0): return st
    return None
