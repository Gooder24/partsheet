"""python3 -m unittest, bez závislostí: kontrola odpovede modelu a tvar piesne (refine.py), bez volania Claude."""
import os, sys, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import refine as R

DRAFT = '''[D]Túžim pri[G]niesť na oltár
[A]život čo v sebe [D]mám

[D]povedz čo ti [G]smiem dať
čo [A]priniesť ti [D]smiem

[D]v tebe dýchať [G]smiem
môj dlh [A]splatil si [D]sám

[D]povedz čo ti [G]smiem dať
čo [A]priniesť ti do máš'''


class Refine(unittest.TestCase):
    def test_chorus_once_is_whole_song(self):
        cp = '[D]Túžim pri[G]niesť na oltár [A]život, čo v sebe [D]mám\n\n®:\n[D]Povedz, čo Ti [G]smiem dať, čo [A]priniesť Ti [D]smiem\n\nV Tebe dýchať smiem, môj dlh splatil si sám\n\n®'
        self.assertEqual(R.check(DRAFT, cp), '')

    def test_half_a_song_is_refused(self):
        self.assertEqual(R.check(DRAFT, '[D]Túžim pri[G]niesť na oltár'), 'chýba koniec piesne')

    def test_invented_chord_and_text_are_refused(self):
        cp = '[D]Túžim pri[G]niesť na oltár\n\n[D]Povedz, čo Ti [G]smiem dať, čo [A]priniesť Ti [E7]smiem'
        self.assertIn('akordy sa zmenili', R.check(DRAFT, cp))
        self.assertIn('priveľa nových slov', R.check(DRAFT, '[D]Úplne iná pieseň o niečom celkom inom, ktorú nikto nikdy nespieval'))

    def test_unsure_word_is_a_word_not_a_chord(self):
        self.assertEqual(R.unnest('máš istú [F#m][pa[D]ru?]'), 'máš istú [F#m][D][paru?]')
        self.assertEqual(R.chords_of('[G]Ty si môj [dom?]'), ['G'])
        self.assertEqual(R.transpose('[A]Ty si môj [dom?]', 2), '[G]Ty si môj [dom?]')
        self.assertEqual(R.words_of('[G]môj [dom?]'), ['moj', 'dom'])

    def test_note_names_the_chords_one_sees(self):
        self.assertEqual(R.transpose_note('Skontroluj: akord E7 na konci, C#m v refréne, A po zmene', '[A]la [E7]la [C#m]la', 2), 'Skontroluj: akord D7 na konci, Hm v refréne, G po zmene')
        self.assertEqual(R.transpose_note('Skontroluj: A chýba slovo, E7/C#m', '[A]la [E7]la [C#m]la', 2), 'Skontroluj: A chýba slovo, D7/Hm')

    def test_capo_gives_open_chords(self):
        cp = '[F]la [Bb]la [C]la [Dm]la'
        capo = R.choose_capo(cp)
        self.assertEqual((capo, R.transpose(cp, capo)), (3, '[D]la [G]la [A]la [Hm]la'))


if __name__ == '__main__':
    unittest.main()
