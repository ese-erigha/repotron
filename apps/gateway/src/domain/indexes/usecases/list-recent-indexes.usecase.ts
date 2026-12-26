import { RECENT_INDEX_COUNT, type IndexView } from 'repotron-domain'

import { getRepositories } from '../../../context.ts'
import { toReadyView } from '../index-view.ts'

const FIXTURE_OWNER = 'developit'
const FIXTURE_NAME = 'mitt'

export async function listRecentIndexes(): Promise<{ indexes: IndexView[] }> {
  const rows = await getRepositories().repositoryIndexes.listRecentReady(RECENT_INDEX_COUNT + 1)
  const repositories = await getRepositories().githubRepositories.listByIds(rows.map((row) => row.repositoryId))
  const byId = new Map(repositories.map((repository) => [repository.id, repository]))
  const indexes = rows.flatMap((row) => {
    const repository = byId.get(row.repositoryId)
    if (!repository || isFixtureRepository(repository)) return []
    return [toReadyView(row, repository)]
  })
  return { indexes: indexes.slice(0, RECENT_INDEX_COUNT) }
}

function isFixtureRepository(repository: { owner: string; name: string }): boolean {
  return repository.owner === FIXTURE_OWNER && repository.name === FIXTURE_NAME
}
