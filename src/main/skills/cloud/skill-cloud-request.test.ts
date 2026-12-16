import { expect, it } from 'vitest'
import { skillCloudRequest } from './skill-cloud-request'

it('refuses hosted skill requests before handing data to a transport', async () => {
  const outbound: string[] = []
  await expect(
    skillCloudRequest({
      apiUrl: 'https://127.0.0.1',
      path: '/v1/skill-packages',
      authToken: 'fixture',
      fetcher: async (url) => {
        outbound.push(String(url))
        return Response.json({ packages: [] })
      }
    })
  ).rejects.toThrow()
  expect(outbound).toEqual([])
})
