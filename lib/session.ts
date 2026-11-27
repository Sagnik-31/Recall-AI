import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
export async function currentUser(){
  const jar=await cookies();
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url||!key)return null;
  const supabase=createServerClient(url,key,{cookies:{
    getAll:()=>jar.getAll(),
    setAll:(cookiesToSet:{name:string;value:string;options:CookieOptions}[])=>{
      cookiesToSet.forEach(({name,value,options})=>jar.set(name,value,options));
    }
  }});
  const {data}=await supabase.auth.getUser();
  return data.user||null;
}
