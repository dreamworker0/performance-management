import { useEffect, useState } from 'react';
import { getMyOrganization, type ApiOrganization } from '../lib/api/organizations';

export function useMyOrganization() {
  const [organization, setOrganization] = useState<ApiOrganization | null>(null);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    try {
      const org = await getMyOrganization();
      setOrganization(org);
    } catch {
      setOrganization(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  return { organization, loading, refresh };
}
