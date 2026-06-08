import { useEffect } from 'react';
import { useWebSocket } from '../../hooks/use-ws';
import { useActivity } from '../../stores/activity.store';
import { disk } from '../../api/client';
import { useQueryClient } from '@tanstack/react-query';

export function WsBridge() {
  const queryClient = useQueryClient();
  const push = useActivity((s) => s.push);

  useWebSocket({
    onMessage: (msg) => {
      if (msg.type === 'activity') {
        push(msg.entry);
        queryClient.invalidateQueries({ queryKey: ['disk-stats'] });
      } else if (msg.type === 'disk') {
        const usage = (msg as any).data;
        queryClient.setQueryData(['disk-usage'], usage);
        queryClient.invalidateQueries({ queryKey: ['disk-usage'] });
      }
    },
  });

  useEffect(() => {
    disk.activity(50).then((a) => useActivity.setState({ entries: a, unread: 0 })).catch(() => {});
  }, []);

  return null;
}
