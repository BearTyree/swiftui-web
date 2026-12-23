"""Render the seven original Coda instrumentals. Example: python3 tools/music/score.py 1 4"""
import sys

from instruments import Session


def soul():
    s = Session(1, 'Velvet Hour', 'Leni Park', 80, 76, .26, .12)
    # F minor, harmonized rising bass to the dominant, middle eight in Ab.
    changes = [
        (41, [56, 60, 63, 67]), (44, [55, 60, 63, 70]), (37, [53, 56, 60, 63]),
        (36, [52, 58, 62, 69]), (41, [56, 60, 63, 67]), (39, [55, 60, 65, 68]),
        (37, [53, 56, 60, 63]), (36, [52, 58, 61, 67]),
        (34, [53, 56, 60, 61]), (39, [55, 58, 61, 65]), (32, [55, 58, 60, 63]),
        (37, [53, 56, 60, 63]), (34, [53, 56, 60, 61]), (39, [55, 58, 61, 65]),
        (43, [53, 58, 61, 65]), (36, [52, 58, 61, 67])
    ]
    theme = [
        [(.54, 72, .31), (1, 75, .29), (1.56, 77, 1.16), (3.18, 75, .57)],
        [(0, 72, 1.27), (1.56, 70, .33), (2, 68, .85)],
        [(.57, 68, .37), (1, 72, .49), (1.56, 75, 1.12), (3, 72, .59)],
        [(0, 70, .85), (1.03, 67, .35), (1.58, 64, 1.52)],
        [(.5, 65, .31), (1, 68, .4), (1.56, 72, .45), (2.03, 75, .9), (3.52, 77, .43)],
        [(0, 75, 1.26), (1.53, 72, .43), (2, 70, .41), (2.54, 68, .93)],
        [(.02, 65, 1.37), (1.58, 68, .32), (2, 72, .81), (3.23, 75, .47)],
        [(0, 73, .82), (1, 72, .21), (1.31, 70, .25), (1.56, 67, .47), (2.19, 64, 1.2)]
    ]
    for bar in range(24):
        start = 4 * bar
        bass, chord = changes[bar % 16]
        if bar == 23:
            bass, chord = changes[0]
            s.chord("rhodes", start, chord + [72, 77], 4.74, .29, roll=.067)
            s.note("finger", start, bass, 3.87, .64, bus=0)
            s.note("reed", start, 65, 2.18, .29)
            continue
        s.chord("rhodes", start + .012, chord, 1.32, .28)
        s.chord("rhodes", start + 1.56, chord[-3:], .34, .17, pan=.22)
        s.chord("rhodes", start + (2.58 if bar % 2 else 2.07), chord, 1.18, .22, roll=.019)
        if bar >= 8:
            s.chord("choir", start, chord[1:], 3.7, .067, .8)
        for t, note, d, gain in [(0, bass, 1.32, .54), (1.57, bass + 7, .32, .28),
                                  (2.55, bass + 12, .66, .42), (3.59, bass + 7, .26, .25)]:
            s.note("finger", start + t, note, d, gain, bus=0)
        s.hit("kick", start, .75)
        s.hit("kick", start + (1.57 if bar % 2 else 2.51), .52)
        for at in (1.04, 3.05):
            s.hit("rim", start + at, .37, -.17)
            s.hit("snare", start + at, .26)
        for n in range(8):
            s.hit("shaker", start + n / 2 + (n % 2) * .07, .17 if n % 2 else .116, .49)
        if 8 <= bar < 16:
            # Let the chord tones of the second keyboard answer the reed.
            s.line("guitar", start, [(.54, chord[0] + 12, .48), (1.05, chord[2] + 12, 1),
                (2.56, chord[-1], .37), (3.03, chord[1], .81)], .22, -.36)
        else:
            s.line("reed", start, theme[bar % 8], .27, .08)
            if bar >= 16:
                s.line("rhodes", start, [(t, p - 12, d) for t, p, d in theme[bar % 8]], .14, -.37)
    s.bounce()


def pop():
    s = Session(2, 'Polaroid Sun', 'Soft Index', 120, 84, .29, .31, 2.8, .49)
    a = [(31, [54, 59, 62, 69]), (38, [54, 57, 61, 64]), (35, [54, 57, 62, 66]), (33, [52, 57, 61, 71])]
    b = [(40, [55, 59, 62, 66]), (35, [54, 59, 62, 69]), (31, [54, 59, 62, 67]), (33, [52, 57, 61, 64])]
    hook = [
        [(0, 74, .62), (.75, 71, .61), (1.5, 69, .49), (2.47, 71, .23), (2.75, 74, 1.25)],
        [(.49, 76, .45), (1, 78, 1.07), (2.23, 76, .23), (2.51, 74, .82)],
        [(0, 73, .4), (.52, 74, .4), (1, 78, 1.1), (2.5, 81, .38), (3, 78, .72)],
        [(0, 76, 1.56), (2.5, 73, .48), (3.25, 69, .38)]
    ]
    for bar in range(40):
        t = bar * 4
        middle = 16 <= bar < 24
        root, notes = (b if middle else a)[bar % 4]
        if bar == 39:
            s.chord('choir', t, a[1][1] + [74], 3.2, .26)
            s.note('sub', t, 38, 2, .57)
            s.note('bell', t, 78, 2, .32)
            continue
        s.chord('choir', t, notes, 3.94, .17, .86, 0)
        arp = [0, 1, 2, 1, 3, 2, 1, 3] if bar % 2 else [0, 1, 2, 3, 2, 1, 3, 1]
        for i, k in enumerate(arp):
            s.note('pluck', t + i / 2, notes[k] + (12 if bar % 8 == 7 else 0),
                   .45, .20 + .07 * (i % 2), -.45 + .9 * (i % 2))
        if bar < 4:
            continue
        if not 16 <= bar < 20:
            for j in (0, 1, 2, 3):
                if bar % 8 != 7 or j != 3:
                    s.hit('kick', t + j, .86)
                    s.hit('open', t + j + .5, .11, .37)
                if j % 2:
                    s.hit('clap', t + j, .57)
                    s.hit('snare', t + j, .43)
            if bar % 8 == 7:
                for j in range(4):
                    s.hit('snare', t + 3 + j / 4, .32 + .11 * j, -.5 + .3 * j)
        for j, up in enumerate([0, 12, 0, 7, 0, 0, 12, 7]):
            if j in (2, 5):
                continue
            s.note('sub', t + j / 2, root + up, .425 if j != 4 else .79, .44)
        if 8 <= bar < 16 or 24 <= bar < 36:
            line = hook[bar % 4]
            s.line('lead', t, line, .342, -.15)
            if bar >= 28:
                s.line('bell', t, [(i, p - 12, d) for i, p, d in line], .21, .34)
        elif middle:
            s.line("bell", t, [(.5, notes[0] + 12, 1.4), (2, notes[1] + 12, 1.75)], .24, .2)
    s.bounce()


def house():
    s = Session(3, 'Third Rail', 'Kite Theory', 125, 80, .39, .36, 3.3, .67)
    changes = [(30, [57, 61, 64, 68]), (30, [57, 61, 64, 68]), (38, [54, 57, 61, 64]),
               (33, [52, 56, 59, 61]), (30, [57, 61, 64, 68]), (30, [57, 61, 64, 68]),
               (35, [54, 57, 61, 62]), (37, [52, 56, 59, 63])]
    for bar in range(40):
        t = bar * 4
        root, chord = changes[bar % 8]
        breakbeat = 16 <= bar < 20 or bar == 23
        if not breakbeat:
            for i in range(4):
                s.hit('kick', t + i, .97)
                if bar >= 2:
                    s.hit('open', t + i + .5, .16, -.22)
                if bar >= 4 and i % 2:
                    s.hit('clap', t + i + .016, .65)
                    s.hit('rim', t + i, .16)
                if 8 <= bar < 36:
                    s.hit('hat', t + i + .273, .125, .44)
                    s.hit('shaker', t + i + .79, .19, -.43)
        if bar < 36:
            for i, d, off in [(0, .27, 0), (.5, .36, 0), (1.26, .43, 12), (1.77, .41, 0),
                               (2.5, .23, 0), (2.77, .45, 7), (3.5, .38, 0)]:
                s.note('sub', t + i, root + off, d, .53 if not breakbeat else .31)
        if bar >= 2:
            for i in ([.5, 2.78] if bar % 2 else [.5, 1.77, 3.27]):
                s.chord('rhodes', t + i, chord, .31 if not breakbeat else 1.18, .206, roll=0)
        if 8 <= bar < 36 and not 12 <= bar < 16:
            s.chord('choir', t, chord[-3:], 3.9, .122, .86)
        if 12 <= bar < 32:
            phrase = [(0, 0), (.75, 1), (1.51, 2), (2.26, 1), (2.75, 3), (3.5, 2)]
            s.line('pluck', t, [(at, chord[k] + 12, .31) for at, k in phrase], .28, .25)
        if bar == 23:
            for j in range(16):
                s.hit('snare', t + j / 4, .04 + .033 * j)
    s.bounce()



def still():
    s = Session(4, 'Still Life', 'Margot Bell', 70, 76, .43, decay=3.3)
    for i in range(28):
        t = 3*i
        root, mid, upper = [(45,52,60), (41,48,57), (48,55,64), (43,50,59),
                            (45,52,60), (38,45,53), (41,48,57), (40,47,56)][i%8]
        s.note('felt',t,root,2.73,.38,-.35)
        s.note('felt',t+.52,mid,2.12,.23,-.15)
        s.note('felt',t+1,upper,1.73,.21,.2)
        m = (76,74,72,67,69,65,64,71)[i%8]
        s.note('felt',t+.066,m,2.71,.31,.24)
        if i%2==0:
            s.note('felt',t+2,upper+12,1.2,.24,.45)
        if 8<=i<24:
            s.note('felt',t+1.53,mid+12,1,.13,.45)
    s.note('felt',84,48,2,.31,-.32)
    s.chord('felt',84,[55,60,64,72],2,.25,roll=.06)
    s.bounce()


def jazz():
    s = Session(5, 'Canal Street', 'Leif Lane', 90, 68, .22)
    for i in range(24):
        t = i*4
        bass,chord = [(38,[53,57,60,64]),(43,[53,57,59,64]),(36,[52,55,59,62]),(33,[49,55,59,65])][i%4]
        for n,k in enumerate((0,7,12,7)):
            s.note('upright',t+n,bass+k,.87,.54,bus=0)
            s.hit('brush',t+n,.18,.35)
            if n%2: s.hit('rim',t+n+.04,.33,-.32)
            else: s.hit('kick',t+n,.52)
        s.chord('rhodes',t+.06,chord,1.65,.24)
        s.chord('rhodes',t+2.61,chord,.54,.16)
        for when,k in ((.63,1),(1,2),(1.64,3),(2,2),(3.59,0)):
            s.note('guitar' if 8<=i<16 else 'bell',t+when,chord[(k+i//4)%4]+12,.38,.18,.25)
    s.chord('rhodes',96,[38,53,57,60,64],3,.25)
    s.bounce()


def june():
    s = Session(6,'June Orchard','Wren August',96,84,.34)
    for i in range(32):
        t=i*4
        chord=[[43,50,59,62,67],[38,50,57,62,66],[40,47,55,59,64],[48,52,55,60,64]][i%4]
        for j,k in enumerate([0,2,3,4,1,3,4,2] if i%2 else [0,2,4,3,1,4,2,3]):
            s.note('nylon',t+j*.5+s.rng.uniform(0,.025),chord[k],1.31,.42 if j%4==0 else .31,-.25)
        if 4<=i<28:
            s.chord('guitar',t+1,chord[1:],.62,.12,.23,.034,.42)
            s.chord('guitar',t+2.5,chord[1:][::-1],.93,.13,.23,.033,.42)
            s.hit('kick',t,.39)
            s.hit('shaker',t+1,.19,.42)
            s.hit('shaker',t+3,.18,.38)
        if 8<=i<24:
            s.note('strings',t,chord[3]+12,2.51,.12,.24)
            s.note('strings',t+2.5,chord[2]+12,1.45,.1,.26)
    s.chord('nylon',128,[43,50,59,62,67],4,.33,roll=.075)
    s.bounce()


def sky():
    s = Session(7,'All the Satellites','Satellites Club',60,86,.62,.55,5.4)
    for i in range(10):
        t=i*8
        notes=[[41,48,57,60,64],[45,52,59,60,67],[43,50,55,59,62],[38,45,53,57,64]][i%4]
        s.chord('cloud',t,notes,7,.2,.84,.12)
        for j,k in enumerate([2,4,3,1,3,2]):
            s.note('bell',t+j*1.25,notes[k]+12,1,.12,.73*(-1)**j)
    s.bounce()


if __name__ == "__main__":
    tracks = [soul, pop, house, still, jazz, june, sky]
    for number in (map(int, sys.argv[1:]) if len(sys.argv) > 1 else range(1, len(tracks)+1)):
        tracks[number - 1]()
