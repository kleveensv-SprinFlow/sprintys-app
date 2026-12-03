import React from 'react';
import { Stack } from 'expo-router';

/** Accès IA: its own stack (keys, creation, guide, notes, activity) pushed on the athlete stack */
export default function AiAccessLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />;
}
