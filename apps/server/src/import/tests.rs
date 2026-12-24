//! The old site's own checks of its import (tests/import_smoke.php on songbook_import), each with the result the PHP
//! gave: port of import.test.ts.
use crate::import::chords::{detect_language, is_chord_line, normalize_chord, render_ir};
use crate::import::format::format_final;
use crate::import::text::{clean_title, extract_upload_meta, plaintext_to_ir, split_songs, strip_song_meta, take_fields, title_looks_truncated};
use crate::{re, shared::engine};

fn fmt(s: &str) -> String {
    format_final(s, false).unwrap()
}
fn read(s: &str) -> String {
    render_ir(&plaintext_to_ir(s), false)
}
fn printed(s: &str) -> String {
    format_final(&read(s), true).unwrap()
}

#[test]
fn drops_a_note_about_the_chords_from_a_title_keeps_a_real_subtitle() {
    assert_eq!(clean_title("Tri slová (NAOZAJ správne akordy)"), "Tri slová");
    assert_eq!(clean_title("Nádherný (Ve Tvém srdci je soucit)"), "Nádherný (Ve Tvém srdci je soucit)");
    assert!(title_looks_truncated("Tlieskanie + G e h A"));
}
#[test]
fn writes_chords_the_slovak_way_and_reads_b_as_h_only_from_an_english_source() {
    for (c, out) in [("F#mi7", "F#m7"), ("Bmi", "Hm"), ("Bbm", "Bm"), ("B", "B"), ("H", "H"), ("A#", "B"), ("A\\C#", "A/C#"), ("(d", "(Dm")] {
        assert_eq!(normalize_chord(c, false), out);
    }
    for (c, out) in [("B", "H"), ("Bb", "B"), ("A#m", "Bm"), ("B/D#", "H/D#")] {
        assert_eq!(normalize_chord(c, true), out);
    }
}
#[test]
fn knows_the_rarer_spellings_the_sites_use_and_the_songbook_knows_them_too() {
    for c in ["A\\C#", "G\\H", "(d", "Es", "As", "D7/9", "A7/4", "Dm7/4", "D5+", "A4sus"] {
        let n = normalize_chord(c, false);
        assert!(is_chord_line(&n) && engine::is_chord_line(&n), "{c}");
    }
    assert_eq!(read("D     A\\C#\nJežiš môj Pán"), "D     A/C#\nJežiš môj Pán");
    assert_eq!(read("[D]Ježiš [A\\C#]môj Pán"), "D     A/C#\nJežiš môj Pán");
}
#[test]
fn takes_the_capo_and_the_original_key_out() {
    let (meta, body) = strip_song_meta("CAPO IV.\niná verzia: E C#m F#7\nText");
    assert_eq!((meta.capo, &*body), (4, "E C#m F#7\nText"));
    assert_eq!(strip_song_meta("D  F#m7        Originál od F\nTonight").1, "D  F#m7\nTonight");
}

#[test]
fn the_songbook_style() {
    for (what, input, out) in [
        ("a chord grid collapses", "| C | C | G | Am |", "C  G  Am"),
        ("an intro keeps its name over its chords", "Predohra: G C D G\n\nG       C\nDlho som blúdil", "Predohra\nG  C  D  G\n\nG       C\nDlho som blúdil"),
        ("markers, no number for a verse sung once, the chorus again only ®", "R:\nC   G\ntext refrénu\n\n1. Sloha\nAm  F\ntext slohy\n\nChorus\nC   G\ntext refrénu", "   C   G\n®: text refrénu\n\nSloha\nAm  F\ntext slohy\n®"),
        ("R. inline is the chorus mark and its repeat a reference", "R. Prvý refrén\nC G\ntext\n\nR. Prvý refrén\ntext", "®: Prvý refrén\nC G\ntext\n®"),
        ("a mark a blank line away stays with its section", "[Chorus]\n\nC G\nPrvý refrén\n\n[Chorus]\n\nPrvý refrén", "   C G\n®: Prvý refrén\n®"),
        ("a different chorus is kept", "[Chorus]\nC G\nPrvý refrén\n\n[Chorus]\nAm F\nIný refrén", "   C G\n®: Prvý refrén\n\n   Am F\n®: Iný refrén"),
        ("verses sung once get no numbers", "1.\nC G\nPrva sloha jedna\n\n2.\nAm F\nDruha sloha dva", "C G\nPrva sloha jedna\n\nAm F\nDruha sloha dva"),
        ("a repeated verse gets its number, the repeat only the number", "1.\nC G\nAlfa text\n\n2.\nAm F\nBeta text\n\n1.\nC G\nAlfa text", "   C G\n1. Alfa text\n\nAm F\nBeta text\n1."),
        ("an outro repeating a verse is a reference", "[Verse 1]\nC G\nPrvý riadok\nD Am\nDruhý riadok\n\n[Verse 2]\nF G\nIná sloha\nC Am\nIný koniec\n\n[Outro]\nC G\nPrvy riadok\nD Am\nDruhy riadok", "   C G\n1. Prvý riadok\nD Am\nDruhý riadok\n\nF G\nIná sloha\nC Am\nIný koniec\n1."),
        ("a chorus repeated with a changed word and /: :/ is only ®", "®:\nEm C\nAko sa zlato v ohni prepaľuje,\nD Em\ntak, Bože, moje srdce v ohni prepaľuj\n\nC G\nChcem byť oddelený, svätý pred Tebou\n\n®:\nEm C\n/: Ako sa zlato v ohni prepaľuje,\nD Em\ntak, Bože, moje srdce v ohni prepáľ :/", "   Em C\n®: Ako sa zlato v ohni prepaľuje,\nD Em\ntak, Bože, moje srdce v ohni prepaľuj\n\nC G\nChcem byť oddelený, svätý pred Tebou\n®"),
        ("an unlabelled song: the block that comes back is the chorus", "G D\nTy si môj Pán a Kráľ\nTebe patrí sláva\n\nAm F\nPrvá sloha o niečom\ninom tu stojí\n\nG D\nTy si môj Pán a Kráľ\nTebe patrí sláva naveky\n\nAm F\nDruhá sloha zas\no niečom ďalšom", "   G D\n®: Ty si môj Pán a Kráľ\nTebe patrí sláva\n\nAm F\nPrvá sloha o niečom\ninom tu stojí\n®\n\nAm F\nDruhá sloha zas\no niečom ďalšom"),
        ("different verses stay as they are", "Am F\nPrvá sloha o niečom\ninom tu stojí\n\nC G\nDruhá sloha je\núplne iná vec", "Am F\nPrvá sloha o niečom\ninom tu stojí\n\nC G\nDruhá sloha je\núplne iná vec"),
        ("chords alone lose dashes and repeats", "Medzihra\nC - - G Am Am", "Medzihra\nC  G  Am"),
        ("Interlude is Medzihra", "[Interlude]\nAm G D G\nAm G D Am7", "Medzihra\nAm  G  D  G\nAm  G  D  Am7"),
        ("B. stands on its own line, a trailing ® right under its stanza", "B. Tell me why\nC G\ntext\n\nkoniec slohy ®", "B:\nTell me why\nC G\ntext\n\nkoniec slohy\n®"),
        ("the chorus mark goes under a chord line with two chords on one beat", "®:\n  F    C  F-G\n/: Ej, slama premilá :/", "     F    C  F-G\n®: /: Ej, slama premilá :/"),
        ("a bare R: after a stanza is ® right under it, the next stanza keeps no number", "®:\nC G\ntext refrénu\n\n2. Druhá sloha\na ešte riadok\nR:\n\n3. Tretia sloha\na posledný riadok\n\nR:", "   C G\n®: text refrénu\n\nDruhá sloha\na ešte riadok\n®\n\nTretia sloha\na posledný riadok\n®"),
        ("Ref. alone is the chorus again", "®:\nC G\ntext refrénu\n\nPrvá sloha\nmá dva riadky\n\nRef.", "   C G\n®: text refrénu\n\nPrvá sloha\nmá dva riadky\n®"),
        ("a song with marks as Karchi writes them stays as it is", "   C\n®: Vánoce, vánoce přicházejí,\nG7            C\nzpívejme přátelé\n\nG\nProč jen děda říct si nedá,\nD7             G\ntluče o stůl v předsíni\n®\n\nNaše teta peče léta\nna vánoce vánočku\n®", "   C\n®: Vánoce, vánoce přicházejí,\nG7            C\nzpívejme přátelé\n\nG\nProč jen děda říct si nedá,\nD7             G\ntluče o stůl v předsíni\n®\n\nNaše teta peče léta\nna vánoce vánočku\n®"),
    ] {
        assert_eq!(fmt(input), out, "{what}");
    }
}
#[test]
fn a_piece_of_the_chorus_without_different_chords_becomes_a_reference() {
    let chorus = "®:\nEm C\nAko sa zlato v ohni prepaľuje\nD Em\ntak Bože moje srdce v ohni prepáľ\nC G D\nJa túžim chváliť Ťa so srdcom čistým\nktoré hľadí len na Teba";
    let out = chorus.replace("®:\nEm C\n", "   Em C\n®: ");
    assert_eq!(fmt(&format!("{chorus}\n\nJa túžim chváliť Ťa so srdcom čistým\nktoré hľadí len na Teba")), format!("{out}\n®"));
    assert!(fmt(&format!("{chorus}\n\nEm C D\nJa túžim chváliť Ťa so srdcom čistým\nEm\nktoré hľadí len na Teba")).contains("Em C D\nJa túžim"));
    assert_eq!(fmt(&format!("{chorus}\n\nEm\nktoré hľadí len na Teba")), format!("{out}\n\nEm\nktoré hľadí len na Teba"));
}
#[test]
fn keeps_a_repeated_chorus_whose_chords_change_even_in_plain_pasted_text() {
    let reordered = "®:\nEm\nTemnota padá,\nC\ntemnota padá,\nG\nkeď Kráľ so svetlom\nD\nvstupuje k nám.\n\nC\nSvetlo vládne a víťazí.\n\n®:\nC\nTemnota padá,\nD\ntemnota padá,\nEm\nkeď Kráľ so svetlom,\nG\nvstupuje k nám.";
    assert_eq!(fmt(reordered).to_lowercase().matches("temnota padá").count(), 4);
    let key_at_end = "®:\nVo viere otcov vytrváme,\ntu ťa náš spev zvelebí.\n\nD       F# Hm   G\nNebudem o milosť prosiť\n\n®:\nA           D\nVo viere otcov vytrváme,\nE              A\ntu ťa náš spev zvelebí.";
    assert!(fmt(key_at_end).contains("A           D"));
    for same in ["   C G\n®: Iný refrén\n\nEm\nAký si dobrý\n\nG\nAký si dobrý", "   C G\n®: Ty si môj Pán a Kráľ\nTebe patrí sláva\n\n   D A\n®: Ty si môj Pán a Kráľ\nTebe patrí sláva"] {
        assert_eq!(fmt(same), same);
    }
}
#[test]
fn is_stable_after_one_call() {
    let once = fmt("R. Refrén\nC G\ntext\n\nR.\n\nR.");
    assert_eq!(fmt(&once), once);
}
#[test]
fn marks_are_not_chords_and_chords_stay_in_place() {
    assert_eq!(read("[Verse 1]\n[C]Text\n[Chorus]\n[G]Refrén"), "[Verse 1]\nC\nText\n[Chorus]\nG\nRefrén");
    let out = fmt(&read("     D        F   G F\nR: Horí ti maštaľ,  horí\n     D        F   G F\n     Horí ti maštaľ,  horí"));
    assert!(!out.contains("D  F  G  F") && out.matches("Horí ti maštaľ").count() == 2);
}

#[test]
fn splits_at_dashes_and_titles_and_reads_each_head() {
    let chunks = split_songs("# Prvá\nAutor A\nC G\ntext\n---\n# Druhá\nAutor B\nAm F\ntext");
    let head = extract_upload_meta(&chunks[0], &[]);
    assert_eq!((chunks.len(), &*head.title, &*head.artist, &*head.body), (2, "Prvá", "Autor A", "C G\ntext"));
    assert_eq!(split_songs("```\n# A\nC\nla la\n# B\nG\nlu lu\n---\n# C\nD\nli li\n```"), ["# A\nC\nla la", "# B\nG\nlu lu", "# C\nD\nli li"]);
}
#[test]
fn never_takes_an_intro_chords_a_category_or_a_capo_for_the_artist() {
    let artist = |s: &str| extract_upload_meta(s, &[]).artist;
    assert_eq!(artist("Mezi horami\nludovka\nMezi horami mezi doly"), "");
    for bad in ["intro: Hm A G F#m", "A, Hm, E, A", "ludovka", "capo VIII", "Medzihra"] {
        assert_eq!(artist(&format!("Pieseň\n{bad}\ntext piesne")), "");
    }
    assert_eq!(artist("Pieseň\nModus\ntext piesne"), "Modus");
    assert_eq!(artist("# Milión žien\nAutor: Slavomír Horov\nD\nMilión žien"), "");
    assert_eq!(artist("# 26\nRytmus: 4/4, ♩=90\nC\nla"), "");
    assert_eq!(extract_upload_meta("C G\nPrvý spievaný riadok\nďalší", &[]).title, "Prvý spievaný riadok");
    assert_eq!(detect_language("Mezi horami mezi doly jako ptak"), "cz");
}

#[test]
fn reads_the_labelled_lines_out_of_a_song() {
    let (f, rest) = take_fields("# Loď\nKapucíni\nTagy: radostná; pokojná\nKategória: Ľudovky\nZdroj: Godzone spevník, s. 12\nYouTube: https://youtu.be/ATzOE3-6BAY\nC\nla\n\nNoty:\nX:1\nK:G\nGABc\n\nR: G\nlu");
    assert_eq!((f.tags.join("|"), f.artist, f.category, f.source), ("radostná|pokojná".into(), String::new(), "Ľudovky".into(), "Godzone spevník, s. 12".into()));
    assert_eq!((&*f.youtube, &*f.abc), ("https://youtu.be/ATzOE3-6BAY", "X:1\nK:G\nGABc"));
    assert_eq!(rest, "# Loď\nKapucíni\nC\nla\n\nR: G\nlu");
    assert_eq!(take_fields("# A\nInterpret: Pokáč\nC\nla").0.artist, "Pokáč");
}
#[test]
fn keeps_chords_without_words_on_one_line_with_their_name_and_repeat() {
    for (line, out) in [("[Em] [A] (4x)", "Em  A  4x"), ("/: [Em] [A] :/", "Em  A  2x"), ("Predohra: [Em] [A] (2x)", "Predohra\nEm  A  2x"), ("[Em]Tu [A]som (4x)", "Em A\nTu som (4x)")] {
        assert_eq!(fmt(&read(&format!("{line}\n\n[G]Dlho som [C]blúdil"))).split("\n\n").next().unwrap(), out);
    }
    assert_eq!(printed("[F#m] [A] / [F#m] [A] [H]\n\n[G]Spievam"), "F#m  A  /  F#m  A  H\n\nG\nSpievam");
}
#[test]
fn reads_chords_in_brackets_and_chords_to_choose_from() {
    assert_eq!(printed("Spievala [G]Glóriu. [D] ([D7])\n\n[C7]\n\nR: [F]Kométa [C]z neba"), "         G       D (D7)\nSpievala Glóriu.\n\nC7\n\n   F      C\n®: Kométa z neba");
    assert_eq!(printed("[G(C)]Búcham"), "G (C)\nBúcham");
    assert_eq!(printed("[G(C)]Búcham na bránu\n[Hm (H)]čo to hráš\n[C#m5b]denne"), "G (C)\nBúcham na bránu\nHm (H)\nčo to hráš\nC#m5b\ndenne");
    assert_eq!(read("[C]J[(D)]e[Em]šu[D/H]a, [G]Pán"), "C (D) Em D/H G\nJešua,       Pán");
}
#[test]
fn keeps_a_chorus_of_a_photo_whose_chords_or_words_change() {
    for song in [
        "®: [G (D)]Nad týmto miestom [C (A)]znie nová pieseň\n\nsloha o [G]niečom\n\n®: [G (A)]Nad týmto miestom [C (D)]znie nová pieseň",
        "®: [G]Nad týmto miestom [C]znie nová pieseň\n\nsloha o [G]niečom\n\n®: [C]Nad týmto miestom [G]znie nová pieseň",
    ] {
        assert_eq!(printed(song).matches("Nad týmto").count(), 2);
    }
    assert!(printed("®: [G]Nad týmto miestom znie\nnová pieseň [D]nádeje\n\n®: [G]Nad Slovenskom znie\nnová pieseň [D]nádeje").contains("Nad Slovenskom znie"));
    let key = printed("®: Vo viere otcov vytrváme\n\nNebudem o milosť prosiť\n\n®: Vo [A]viere otcov [D]vytrváme");
    assert!(re!(r"A +D\n®: Vo viere").test(&key));
}
