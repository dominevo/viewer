import { describe, expect, it } from 'vitest'
import { fuzzyScore, fuzzySearch } from '../fuzzy-search-model.js'

const TITLES = ['Il faro d’inverno', 'Cronache di Porto Sale', 'Controvento', 'Gli orologiai di Vetro', 'Linea 47', 'L’ultima estate a Borgo Chiaro', 'Nebbia a mezzogiorno', 'Stazione Ambra']
const find = (query: string, items: readonly string[] = TITLES): readonly string[] => fuzzySearch(items, query, (t) => t)

describe('fuzzySearch: what it forgives', () => {
  it.each([
    ['faor inv', 'Il faro d’inverno'],
    ['FARO', 'Il faro d’inverno'],
    ['dinverno', 'Il faro d’inverno'],
    ["d'inverno", 'Il faro d’inverno'],
    ['inverno faro', 'Il faro d’inverno'],
    ['controvneto', 'Controvento'],
    ['contrvento', 'Controvento'],
    ['orologgiai', 'Gli orologiai di Vetro'],
    ['orolgia', 'Gli orologiai di Vetro'],
    ['stazzione ambr', 'Stazione Ambra'],
    ['lin 47', 'Linea 47'],
  ])('%s finds %s, first', (query, title) => {
    expect(find(query)[0]).toBe(title)
  })

  it('ignores accents and punctuation on both sides', () => {
    expect(find('perche no', ['Perché, no?'])).toEqual(['Perché, no?'])
    expect(find('perché-no', ['Perche no'])).toEqual(['Perche no'])
    expect(find('север', ['Крайний Север'])).toEqual(['Крайний Север'])
  })
})

describe('fuzzySearch: what it does not find', () => {
  it('wants every word of the query', () => {
    expect(find('faro estate')).toEqual([])
    expect(find('faro zzz')).toEqual([])
  })

  it('tolerates nothing in a very short word', () => {
    expect(find('sala', ['Sal'])).toEqual([])
    expect(find('ora', ['Oro', 'Ore'])).toEqual([])
    expect(find('la', ['Il lago', 'Lo zio'])).toEqual(['Il lago'])
  })

  it('tolerates nothing in a number or a code', () => {
    expect(find('2023', ['Anno 2024', 'Anno 2023'])).toEqual(['Anno 2023'])
    expect(find('s03e04', ['S03E05', 'S03E04'])).toEqual(['S03E04'])
  })

  it('allows one mistake in a middle word and two in a long one, not more', () => {
    expect(find('foru', ['Faro'])).toEqual([])
    expect(find('corntovnto', ['Controvento'])).toEqual([])
    expect(find('kontrofento', ['Controvento'])).toEqual(['Controvento'])
  })

  it('does not take a different short word for the beginning of a long one', () => {
    expect(find('mare', ['Cartografo', 'Il martello', 'Mare lungo'])).toEqual(['Mare lungo'])
  })

  it('does not look inside a word', () => {
    expect(find('vento', ['Controvento'])).toEqual([])
  })
})

describe('fuzzySearch: the order', () => {
  it('puts whole words before beginnings before mistakes', () => {
    expect(find('porto', ['Il corto', 'Portofino', 'Porto Sale'])).toEqual(['Porto Sale', 'Portofino', 'Il corto'])
  })

  it('keeps the original order on a tie', () => {
    expect(find('porto', ['Porto B', 'Porto A', 'Porto C'])).toEqual(['Porto B', 'Porto A', 'Porto C'])
  })

  it('an empty query, or one of punctuation only, returns everything as it was', () => {
    expect(find('')).toEqual(TITLES)
    expect(find('  ’ ')).toEqual(TITLES)
  })

  it('takes several texts per item, the best one counting, absent ones skipped', () => {
    const items = [
      { id: 'a', title: 'Il faro', original: null },
      { id: 'b', title: 'Notte', original: 'The Lighthouse' },
      { id: 'c', title: 'Lighthous', original: undefined },
    ]
    const ids = (q: string): readonly string[] => fuzzySearch(items, q, (i) => [i.title, i.original]).map((i) => i.id)
    expect(ids('lighthouse')).toEqual(['b', 'c'])
    expect(ids('faro')).toEqual(['a'])
  })

  it('does not change the list it is given', () => {
    const items = Object.freeze(['Portofino', 'Porto'])
    expect(find('porto', items)).toEqual(['Porto', 'Portofino'])
    expect(items).toEqual(['Portofino', 'Porto'])
  })
})

describe('fuzzyScore', () => {
  it('is 0 at best, higher for worse, null for no match', () => {
    expect(fuzzyScore('Porto', '')).toBe(0)
    expect(fuzzyScore('Porto', 'porto')).toBe(0)
    const beginning = fuzzyScore('Portofino', 'porto') ?? Number.NaN
    const mistake = fuzzyScore('Corto', 'porto') ?? Number.NaN
    expect(beginning).toBeGreaterThan(0)
    expect(mistake).toBeGreaterThan(beginning)
    expect(fuzzyScore('Porto', 'vetro')).toBeNull()
  })
})
