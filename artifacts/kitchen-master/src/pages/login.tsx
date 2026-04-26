import { useState } from 'react';
import { useLocation } from 'wouter';
import { supabase } from '@/lib/supabase';
import { useGetHouseholdMembers } from '@workspace/api-client-react';
import { ChefHat, Eye, EyeOff, Loader2 } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';

export default function Login() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  
  // Login State
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  
  // Register State
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [regSize, setRegSize] = useState('2');
  const [regCulture, setRegCulture] = useState('South Indian');

  const { refetch: refetchMembers } = useGetHouseholdMembers({
    query: { enabled: false, queryKey: ['household-members-check'] }
  });

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginEmail || !loginPassword) return;
    
    setIsLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: loginEmail,
        password: loginPassword,
      });

      if (error) throw error;
      
      if (data.user) {
        // Check if they have household members
        const membersRes = await refetchMembers();
        const members = membersRes.data || [];
        
        if (members.length === 0) {
          setLocation('/app/profile?setup=true');
        } else {
          setLocation('/app/home');
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Please check your credentials.";
      toast({
        variant: "destructive",
        title: "Login failed",
        description: message,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regEmail || !regPassword || !regName) return;
    if (regPassword !== regConfirm) {
      toast({ variant: "destructive", title: "Passwords don't match" });
      return;
    }
    
    setIsLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: regEmail,
        password: regPassword,
        options: {
          data: {
            full_name: regName,
            household_size: parseInt(regSize),
            food_culture: regCulture
          }
        }
      });

      if (error) throw error;
      
      if (data.user) {
        toast({
          title: "Account created!",
          description: "Welcome to Kitchen Master.",
        });
        setLocation('/app/profile?setup=true');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Please try again.";
      toast({
        variant: "destructive",
        title: "Registration failed",
        description: message,
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-background flex flex-col pt-12 pb-6 px-6 sm:max-w-[390px] sm:mx-auto">
      <div className="flex flex-col items-center mb-8">
        <div className="w-16 h-16 bg-secondary rounded-full flex items-center justify-center shadow-lg mb-4">
          <ChefHat size={32} className="text-white" strokeWidth={2.5} />
        </div>
        <h1 className="text-2xl font-bold text-foreground">Welcome Back</h1>
        <p className="text-sm text-muted-foreground text-center">Plan meals & manage groceries</p>
      </div>

      <Tabs defaultValue="login" className="w-full flex-1 flex flex-col">
        <TabsList className="grid w-full grid-cols-2 mb-8 rounded-[14px]">
          <TabsTrigger value="login" className="rounded-[12px]">Login</TabsTrigger>
          <TabsTrigger value="register" className="rounded-[12px]">Register</TabsTrigger>
        </TabsList>
        
        <TabsContent value="login" className="flex-1 animate-in fade-in duration-300">
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="login-email">Email Address</Label>
              <Input 
                id="login-email" 
                type="email" 
                placeholder="you@example.com" 
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                className="rounded-[12px]"
              />
            </div>
            
            <div className="space-y-2 relative">
              <Label htmlFor="login-password">Password</Label>
              <div className="relative">
                <Input 
                  id="login-password" 
                  type={showPassword ? "text" : "password"} 
                  placeholder="••••••••" 
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                  className="rounded-[12px] pr-10"
                />
                <button 
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div className="pt-4">
              <Button type="submit" disabled={isLoading} className="w-full bg-secondary hover:bg-accent text-white rounded-[14px] h-12 text-base font-semibold shadow-md">
                {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Sign In'}
              </Button>
            </div>
          </form>
        </TabsContent>
        
        <TabsContent value="register" className="flex-1 animate-in fade-in duration-300">
          <form onSubmit={handleRegister} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reg-name">Full Name</Label>
              <Input id="reg-name" placeholder="John Doe" value={regName} onChange={(e) => setRegName(e.target.value)} required className="rounded-[12px]" />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="reg-email">Email Address</Label>
              <Input id="reg-email" type="email" placeholder="you@example.com" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} required className="rounded-[12px]" />
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="reg-password">Password</Label>
                <Input id="reg-password" type="password" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} required className="rounded-[12px]" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="reg-confirm">Confirm</Label>
                <Input id="reg-confirm" type="password" value={regConfirm} onChange={(e) => setRegConfirm(e.target.value)} required className="rounded-[12px]" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Household Size</Label>
                <Select value={regSize} onValueChange={setRegSize}>
                  <SelectTrigger className="rounded-[12px]">
                    <SelectValue placeholder="Size" />
                  </SelectTrigger>
                  <SelectContent>
                    {[1,2,3,4,5,6,7,8,9,10].map(n => (
                      <SelectItem key={n} value={n.toString()}>{n}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Food Culture</Label>
                <Select value={regCulture} onValueChange={setRegCulture}>
                  <SelectTrigger className="rounded-[12px]">
                    <SelectValue placeholder="Culture" />
                  </SelectTrigger>
                  <SelectContent>
                    {['South Indian', 'North Indian', 'Kerala', 'Bengali', 'Gujarati'].map(c => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="pt-4">
              <Button type="submit" disabled={isLoading} className="w-full bg-secondary hover:bg-accent text-white rounded-[14px] h-12 text-base font-semibold shadow-md">
                {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Create Account'}
              </Button>
            </div>
          </form>
        </TabsContent>
      </Tabs>
    </div>
  );
}
