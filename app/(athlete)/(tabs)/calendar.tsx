import React, { useState, useEffect, useCallback } from 'react';
import { MonthlyCalendar, MonthWorkout } from '../../../src/shared/components/MonthlyCalendar';
import { workoutService } from '../../../src/services/workoutService';
import { periodService } from '../../../src/services/periodService';
import { TrainingPeriod } from '../../../src/types/period';
import { useAuthStore } from '../../../src/store/authStore';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { GlassScreen } from '../../../src/shared/components/GlassScreen';
import { useTabBarSpace } from '../../../src/shared/hooks/useTabBarSpace';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function CalendarScreen() {
  const params = useLocalSearchParams();
  const athleteId = params.athleteId as string;
  const readonly = params.readonly === 'true';

  const { user } = useAuthStore();
  const router = useRouter();
  const tabBarSpace = useTabBarSpace(8);
  const insets = useSafeAreaInsets();

  const [selectedDate, setSelectedDate] = useState(new Date());
  const [monthWorkouts, setMonthWorkouts] = useState<MonthWorkout[]>([]);
  const [periods, setPeriods] = useState<TrainingPeriod[]>([]);

  // === Load month overview (workouts & periods in consultation mode) ===
  const loadMonthData = useCallback(async (year: number, month: number) => {
    const targetId = athleteId || user?.id;
    if (!targetId) return;
    try {
      const [workoutsData, periodsData] = await Promise.all([
        workoutService.fetchWorkoutsForMonth(targetId, year, month, 'athlete'),
        periodService.fetchPeriodsForMonth(targetId, year, month, 'athlete'),
      ]);
      setMonthWorkouts(workoutsData || []);
      setPeriods(periodsData || []);
    } catch (error) {
      console.error('Error loading athlete calendar month data:', error);
    }
  }, [user?.id, athleteId]);

  useFocusEffect(
    useCallback(() => {
      loadMonthData(selectedDate.getFullYear(), selectedDate.getMonth());
    }, [loadMonthData, selectedDate])
  );

  const handleMonthChange = useCallback((year: number, month: number) => {
    loadMonthData(year, month);
  }, [loadMonthData]);

  // 1st click: selects date
  const handleSelectDate = (date: Date) => {
    setSelectedDate(date);
  };

  // 2nd click on selected date: opens day view
  const handleOpenDate = (date: Date) => {
    if (readonly) return; // Disable opening day view for edits if coach is in readonly mode
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const dateString = `${year}-${month}-${day}`;
    router.push(`/(athlete)/day/${dateString}`);
  };

  return (
    // The month title is the large title; content scrolls under the floating tab bar
    <GlassScreen>
      <MonthlyCalendar
        topInset={insets.top}
        bottomInset={tabBarSpace}
        selectedDate={selectedDate}
        onSelectDate={handleSelectDate}
        onOpenDate={handleOpenDate}
        monthWorkouts={monthWorkouts}
        periods={periods}
        isCoach={false}
        onMonthChange={handleMonthChange}
      />
    </GlassScreen>
  );
}

