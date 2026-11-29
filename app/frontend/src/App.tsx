import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from '@/context/auth-provider';
import { PermissionsProvider } from '@/context/PermissionsProvider';
import AppRoutes from '@/routes/AppRoutes';

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <PermissionsProvider>
          <AppRoutes />
        </PermissionsProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
