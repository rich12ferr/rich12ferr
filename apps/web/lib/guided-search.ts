/** Compact, client-safe projection of a youth listing for the homepage guided search. */
export type GuidedSearchEntry = {
  slug: string
  title: string
  organization: string
  sport: string
  season: string | null
  minGrade: number | null
  maxGrade: number | null
  open: boolean
}

export type GuidedSelection = {
  grade: number | null
  sport: string | null
  season: string | null
}

/**
 * A listing fits a grade when the grade is inside its range or the listing
 * states no grade range. The search page also shows "check program rules"
 * listings lower down, so this count is the strong matches only.
 */
function fitsGrade(entry: GuidedSearchEntry, grade: number | null) {
  if (grade === null) return true
  if (entry.minGrade === null && entry.maxGrade === null) return true
  if (entry.minGrade !== null && grade < entry.minGrade) return false
  if (entry.maxGrade !== null && grade > entry.maxGrade) return false
  return true
}

export function matchGuidedSearch(entries: GuidedSearchEntry[], selection: GuidedSelection) {
  const matches = entries.filter(
    (entry) =>
      fitsGrade(entry, selection.grade) &&
      (selection.sport === null || entry.sport === selection.sport) &&
      (selection.season === null || entry.season === selection.season),
  )
  const openFirst = [...matches].sort((a, b) => Number(b.open) - Number(a.open))
  return {
    total: matches.length,
    openNow: matches.filter((entry) => entry.open).length,
    preview: openFirst.slice(0, 3),
  }
}
