export interface TasteGroup {
  id: string;
  name: string;
}

export interface RatedPosition {
  id: string;
  rating: number;
  style: TasteGroup | null;
  brewery: TasteGroup;
  tags: TasteGroup[];
}

function mean(values: number[]) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function shared<T>(left: Map<string, T>, right: Map<string, T>) {
  return [...left].flatMap(([id, own]) => {
    const other = right.get(id);
    return other === undefined ? [] : [{own, other}];
  });
}

function groups(positions: RatedPosition[], select: (position: RatedPosition) => TasteGroup[]) {
  const values = new Map<string, {name: string; ratings: number[]}>();
  for (const position of positions) {
    for (const {id, name} of select(position)) {
      const group = values.get(id) ?? {name, ratings: []};
      group.ratings.push(position.rating);
      values.set(id, group);
    }
  }
  return new Map([...values].flatMap(([id, {name, ratings}]) => ratings.length >= 2
    ? [[id, {name, rating: mean(ratings)}] as const] : []));
}

export function compareTaste(own: RatedPosition[], friend: RatedPosition[]) {
  if (own.length < 3 || friend.length < 3) return {status: 'insufficient' as const};
  const ownMean = mean(own.map(position => position.rating));
  const friendMean = mean(friend.map(position => position.rating));
  const difference = (ownRating: number, friendRating: number) =>
    Math.abs((ownRating - ownMean) - (friendRating - friendMean));
  // A two-star gap after centering is the largest meaningful distance.
  const similarity = (distance: number) => Math.max(0, 1 - distance / 8);
  const positions = shared(new Map(own.map(p => [p.id, p.rating])), new Map(friend.map(p => [p.id, p.rating])));
  const compareGroups = (select: (position: RatedPosition) => TasteGroup[]) =>
    shared(groups(own, select), groups(friend, select)).map(({own, other}) => ({
      name: own.name,
      gap: difference(own.rating, other.rating),
      ownPreference: own.rating - ownMean,
      friendPreference: other.rating - friendMean,
      favorite: Math.min(own.rating, other.rating) >= 14 &&
        own.rating >= ownMean && other.rating >= friendMean,
    }));
  const styles = compareGroups(p => p.style ? [p.style] : []);
  const breweries = compareGroups(p => [p.brewery]);
  const tags = compareGroups(p => p.tags);
  const evidence = [
    {weight: 45, goal: 5, minimum: 2, gaps: styles.map(group => group.gap)},
    {weight: 35, goal: 10, minimum: 3, gaps: positions.map(p => difference(p.own, p.other))},
    {weight: 10, goal: 4, minimum: 2, gaps: breweries.map(group => group.gap)},
    {weight: 10, goal: 4, minimum: 2, gaps: tags.map(group => group.gap)},
  ].filter(component => component.gaps.length >= component.minimum);
  if (!evidence.length) return {status: 'insufficient' as const};
  const weight = evidence.reduce((total, item) => total + item.weight, 0);
  const score = evidence.reduce((total, item) => total + item.weight * mean(item.gaps.map(similarity)), 0) / weight;
  const coverage = evidence.reduce((total, item) =>
    total + item.weight * Math.min(1, item.gaps.length / item.goal), 0);
  type Group = typeof styles[number];
  const byName = (a: Group, b: Group) => a.name < b.name ? -1 : Number(a.name > b.name);
  const favorites = (groups: Group[]) => groups.filter(group => group.favorite)
    .sort((a, b) => Math.min(b.ownPreference, b.friendPreference) -
      Math.min(a.ownPreference, a.friendPreference) || byName(a, b))
    .slice(0, 4).map(group => group.name);
  return {
    status: 'ready' as const,
    score: Math.round(score * 20) * 5,
    confidence: coverage >= 70 ? 'high' : coverage >= 35 ? 'medium' : 'low',
    commonPositions: positions.length,
    averageRatingDifference: positions.length >= 3
      ? Math.round(mean(positions.map(p => Math.abs(p.own - p.other))) * 2.5) / 10 : null,
    favoriteStyles: favorites(styles),
    favoriteBreweries: favorites(breweries),
    differentStyles: styles.filter(group => group.gap >= 4)
      .sort((a, b) => b.gap - a.gap || byName(a, b)).slice(0, 4).map(group => group.name),
    styles: [...styles].sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.gap - a.gap || byName(a, b))
      .slice(0, 6).map(group => ({
        name: group.name,
        own: preference(group.ownPreference),
        friend: preference(group.friendPreference),
      })),
    favoriteTags: favorites(tags),
  };
}

function preference(delta: number) {
  return delta >= 2 ? 'above' : delta <= -2 ? 'below' : 'typical';
}
