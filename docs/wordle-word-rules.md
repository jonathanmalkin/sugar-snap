# Sugar Snap Wordle: word rules

Generated data lives in `src/wordle/words.ts` and `src/wordle/clues.ts`. Rebuild with:

```
pip install wordfreq
python scripts/wordle-data/gen.py . scripts/wordle-data
```

## Answers (1,801 words)

Common everyday 5-letter words. Excluded from answers, following the same idea as the NYT editor's list:

- **Plurals and -s forms** (cakes, women)
- **Past tense** (-ed words like baked, and forms like began or drank). Words mainly used another way stay in (bound, spent, broke).
- **Comparisons** (-er and -est forms like wiser, paler, older)
- **Offensive words** and slurs
- **Obscure, archaic or British-only words** (quoth, twixt, lorry, fibre)

## Guesses (8,535 words)

Any real dictionary word counts as a guess, including rarer words that are never answers, so players are not punished for knowing a real word. Junk entries with no dictionary or usage record were removed (about 3,170).

A real word that breaks an answer rule (plural, past tense, comparison, blocked) is **rejected with the rule's name and does not use up a row**.

## Clues and definitions

Written for the everyday meaning (replaces WordNet's first-listed sense). Each answer has:

1. **Category** (Hint 1)
2. **Crossword clue** (Hint 2), never containing the answer
3. **Definition**, shown after the round

Hint sequence: Category, Clue, First letter, Reveal.

## Difficulty (Unlimited only)

Score per answer: commonness (wordfreq), trap neighbors (other answers one letter away, like hatch, catch, latch), average guesses for a solver bot from three openers, and letter rarity plus repeated letters. Split 35% Easy, 35% Medium, 30% Hard. Bot average: Easy 3.2, Medium 3.6, Hard 4.2 guesses.

## Daily

Nov 28 to Dec 5, 2026 keep the words already served (`LEGACY_DAILY`). The cleaned deck starts Dec 6 and never repeats those words.
