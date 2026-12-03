import React from 'react';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { CapsuleTab, CapsuleTabBar } from '../../../shared/components/CapsuleTabBar';

const ATHLETE_TABS: Record<string, CapsuleTab> = {
  index: { name: 'index', label: 'Accueil', icon: 'home-outline', iconActive: 'home' },
  calendar: { name: 'calendar', label: 'Séances', icon: 'calendar-clear-outline', iconActive: 'calendar-clear' },
  nutrition: { name: 'nutrition', label: 'Nutrition', icon: 'restaurant-outline', iconActive: 'restaurant' },
  message: { name: 'message', label: 'Messages', icon: 'chatbubble-outline', iconActive: 'chatbubble' },
};

export const AthleteTabBar: React.FC<BottomTabBarProps> = (props) => {
  const { state } = props;
  // Fetch des non-lus
  const [unreadCount, setUnreadCount] = React.useState(0);

  React.useEffect(() => {
    const fetchUnreads = async () => {
      try {
        const { supabase } = require('../../../services/supabase');
        const { useAuthStore } = require('../../../store/authStore');
        const { chatService } = require('../../../services/chatService');
        const user = useAuthStore.getState().user;
        if (!user?.id) return;

        const { data } = await supabase
          .from('team_members')
          .select('team_id, status, teams ( coach_id )')
          .eq('user_id', user.id)
          .eq('status', 'approved')
          .maybeSingle();

        if (data && data.teams) {
          const t = Array.isArray(data.teams) ? data.teams[0] : data.teams;
          const summary = await chatService.getAthleteGroupDiscussions(data.team_id, t.coach_id);
          let count = 0;
          if (summary?.team?.unread_count) count += summary.team.unread_count;
          if (summary?.coach?.unread_count) count += summary.coach.unread_count;
          setUnreadCount(count);
        } else {
          setUnreadCount(0);
        }
      } catch (e) {
        // fail silently
      }
    };

    fetchUnreads();
  }, [state.index]);

  return <CapsuleTabBar {...props} tabs={ATHLETE_TABS} badges={{ message: unreadCount }} tourPrefix="athlete" />;
};
