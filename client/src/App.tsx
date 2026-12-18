import React from 'react';
import { MotionConfig } from 'framer-motion';
import { RouterProvider } from 'react-router-dom';
import { router } from './app/router/routes';
import { AppQueryProvider } from './app/providers/QueryClientProvider';
import { AuthProvider } from './app/providers/AuthProvider';
import { ThemeProvider } from './app/providers/ThemeProvider';

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <AppQueryProvider>
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </AppQueryProvider>
      </MotionConfig>
    </ThemeProvider>
  );
};
