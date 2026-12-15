function levenshtein(left, right) {
  const a = String(left);
  const b = String(right);
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const previous = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = previous;
    }
  }
  return row[b.length];
}

function bestMatch(value, candidates, maxDistance = Infinity) {
  let best = null;
  let distance = maxDistance;
  for (const candidate of candidates) {
    const candidateDistance = levenshtein(String(value).toLowerCase(), String(candidate).toLowerCase());
    if (candidateDistance < distance) {
      best = candidate;
      distance = candidateDistance;
    }
  }
  return best;
}

module.exports = { levenshtein, bestMatch };
