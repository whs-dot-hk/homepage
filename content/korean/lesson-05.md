+++
title = "Syllable Block Architecture"
description = "Understand how Hangul letters pack into balanced square syllable blocks depending on vowel orientation."
template = "korean-lesson.html"
weight = 5

[extra]
lesson = 5
phase = 1
grammar_point = "CV · CVC · CVCC"
romaji = "Block Geometry"
pattern = "[Initial] + [Medial Vowel] (+ [Final Batchim])"
dialogue_title = "Reading Names & Signs"

[[extra.examples]]
ko = "한국"
pronunciation = "한국"
romaji = "han-guk"
en = "Korea"
note = "한 = ㅎ+ㅏ+ㄴ (side-by-side + bottom); 국 = ㄱ+ㅜ+ㄱ (top-to-bottom + bottom)."
audio = "/media/korean/lesson-05-ex-1.mp3"

[[extra.examples]]
ko = "서울"
pronunciation = "서울"
romaji = "seo-ul"
en = "Seoul"
note = "서 = ㅅ+ㅓ (left-right); 을 = ㅇ+ㅡ+ㄹ (top-middle-bottom)."
audio = "/media/korean/lesson-05-ex-2.mp3"

[[extra.examples]]
ko = "부산"
pronunciation = "부산"
romaji = "bu-san"
en = "Busan"
note = "부 = ㅂ+ㅜ (top-bottom); 산 = ㅅ+ㅏ+ㄴ (left-right + bottom)."
audio = "/media/korean/lesson-05-ex-3.mp3"

[[extra.examples]]
ko = "김치"
pronunciation = "김치"
romaji = "gim-chi"
en = "kimchi"
note = "김 = ㄱ+ㅣ+ㅁ; 치 = ㅊ+ㅣ."
audio = "/media/korean/lesson-05-ex-4.mp3"

[[extra.dialogue]]
speaker = "A"
ko = "어디에서 왔어요?"
romaji = "Eo-di-e-seo wa-sseo-yo?"
en = "Where are you from?"
audio = "/media/korean/lesson-05-dlg-1.mp3"

[[extra.dialogue]]
speaker = "B"
ko = "한국 서울에서 왔어요."
romaji = "Han-guk Seo-u-re-seo wa-sseo-yo."
en = "I came from Seoul, Korea."
audio = "/media/korean/lesson-05-dlg-2.mp3"

[[extra.dialogue]]
speaker = "A"
ko = "아, 서울! 가 보고 싶어요."
romaji = "A, Seo-ul! Ga bo-go si-peo-yo."
en = "Ah, Seoul! I want to visit."
audio = "/media/korean/lesson-05-dlg-3.mp3"

[[extra.quiz]]
question = "Where does the vowel ㅜ sit relative to the initial consonant?"
options = ["To the right", "Below the consonant", "To the left", "Inside the consonant"]
answer = 1
explanation = "Horizontal vowels (ㅗ, ㅜ, ㅡ) sit directly below the initial consonant."

[[extra.quiz]]
question = "In the syllable 한 (han), which letter is the batchim (bottom consonant)?"
options = ["ㅎ", "ㅏ", "ㄴ", "ㅇ"]
answer = 2
explanation = "ㄴ sits at the bottom of the block 한 as the final consonant (batchim)."

+++

## How Syllable Blocks Stack

Every Korean syllable fits inside an imaginary square. The placement of the **vowel** determines whether the block grows horizontally, vertically, or stacks top-to-bottom:

| Vowel Shape | Layout | Example |
| :--- | :--- | :--- |
| Vertical (**ㅏ, ㅓ, ㅣ, ㅐ, ㅔ**) | Consonant **left**, vowel **right** | **가, 나, 서, 미** |
| Horizontal (**ㅗ, ㅜ, ㅡ**) | Consonant **top**, vowel **bottom** | **고, 누, 그** |
| Complex (**ㅘ, ㅝ, ㅢ**) | Consonant **top-left**, vowel wraps around | **과, 뭐, 의** |
| With Batchim (final consonant) | Final consonant sits at the **bottom** | **한, 국, 문** |

> **Golden Rule:** Always read each syllable block **top-left → right → bottom**. Never read letter-by-letter across different blocks.
