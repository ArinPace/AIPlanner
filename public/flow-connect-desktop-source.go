// Flow Connect desktop integration. Modified from ConnectChats self-hosted (AGPL-3.0).
package main

import (
 "context"
 "crypto/subtle"
 "encoding/json"
 "net"
 "net/http"
 "os"
 "strings"
 "time"
)

func desktopEnabled() bool { return os.Getenv("FLOW_CONNECT_DESKTOP")=="1" }
func desktopAllowed(r *http.Request, token string) bool {
 host,_,err:=net.SplitHostPort(r.Host); if err!=nil {host=r.Host}
 // The published Docker port is loopback-only; reject other Host/Origin values too.
 if host!="localhost" && host!="127.0.0.1" {return false}
 if origin:=r.Header.Get("Origin");origin!="" && origin!="http://localhost:8787" && origin!="http://127.0.0.1:8787" {return false}
 got:=strings.TrimPrefix(r.Header.Get("Authorization"),"Bearer ")
 return len(token)>=32 && subtle.ConstantTimeCompare([]byte(got),[]byte(token))==1
}
func (d *Dashboard) desktopRoutes(mux *http.ServeMux) {
 if !desktopEnabled(){return}
 token:=os.Getenv("FLOW_DESKTOP_TOKEN")
 protect:=func(next http.HandlerFunc)http.HandlerFunc{return func(w http.ResponseWriter,r *http.Request){
  w.Header().Set("Cache-Control","no-store")
  if !desktopAllowed(r,token){http.Error(w,"Desktop authorization required.",401);return};next(w,r)
 }}
 mux.HandleFunc("POST /desktop/session",protect(func(w http.ResponseWriter,r *http.Request){d.auth.Start(w,r);http.Redirect(w,r,"/",303)}))
 mux.HandleFunc("POST /desktop/x/session",protect(d.desktopXSession))
 mux.HandleFunc("GET /desktop/x/login-state",protect(d.desktopXLoginState))
 mux.HandleFunc("POST /desktop/x/input",protect(d.desktopXInput))
 mux.HandleFunc("GET /desktop/status",protect(func(w http.ResponseWriter,r *http.Request){
  connected:=false;account:="";pending:=false
  if p:=d.bridges.Get("x");p!=nil {ctx,cancel:=context.WithTimeout(r.Context(),3*time.Second);defer cancel();if accounts,err:=p.Accounts(ctx);err==nil {for _,a:=range accounts {if a.State=="CONNECTED" {connected=true;account=a.Name;break}}};if login,err:=p.Login(ctx);err==nil&&login!=nil&&login.Step!=nil {pending=login.Step.Type!="complete"}}
  w.Header().Set("Content-Type","application/json");_=json.NewEncoder(w).Encode(map[string]any{"connected":connected,"account":account,"pending":pending})
 }))
}
func (d *Dashboard) desktopXSession(w http.ResponseWriter,r *http.Request){
 r.Body=http.MaxBytesReader(w,r.Body,16384)
 var input struct {Cookies map[string]string `json:"cookies"`}
 if json.NewDecoder(r.Body).Decode(&input)!=nil||input.Cookies["auth_token"]==""||input.Cookies["ct0"]=="" {http.Error(w,"Sign in to X first.",400);return}
 p:=d.bridges.Get("x");if p==nil {http.Error(w,"X connector unavailable.",503);return}
 ctx,cancel:=context.WithTimeout(r.Context(),45*time.Second);defer cancel()
 d.bridges.Ensure(p)
 for {_,running,_:=p.Status();if running{break};select{case <-ctx.Done():http.Error(w,"X connector is starting. Try again.",503);return;case <-time.After(150*time.Millisecond):}}
 // Never return the imported session or raw upstream errors to the desktop host.
 _=p.Cancel(ctx)
 if _,err:=p.StartLogin(ctx,"cookies");err!=nil{http.Error(w,"Could not start X sign-in. Try again.",502);return}
 values:=map[string]string{"auth_token":input.Cookies["auth_token"],"ct0":input.Cookies["ct0"]}
 if err:=p.Submit(ctx,values);err!=nil {http.Error(w,"X needs another sign-in step. Continue in Flow Connect.",502);return}
 w.Header().Set("Content-Type","application/json");_,_=w.Write([]byte(`{"ok":true}`))
}

// Export only current input descriptors, never cookie sources, defaults or session keys.
func (d *Dashboard) desktopXLoginState(w http.ResponseWriter,r *http.Request){
 result:=map[string]any{"needsInput":false,"pending":false}
 if p:=d.bridges.Get("x");p!=nil {
  ctx,cancel:=context.WithTimeout(r.Context(),5*time.Second);defer cancel()
  if st,err:=p.Login(ctx);err==nil&&st!=nil&&st.Step!=nil&&st.Step.Type!="complete" {
   result["pending"]=true
   if st.Step.Type=="user_input"&&st.Step.UserInput!=nil {
    fields:=[]map[string]string{}
    for _,field:=range st.Step.UserInput.Fields {
     if len(fields)>=8 {break}
     typ:="text";if field.Type=="password"||field.Type=="2fa_code" {typ=field.Type}
     fields=append(fields,map[string]string{"id":field.ID,"name":string(field.Name),"type":typ})
    }
    result["needsInput"]=true;result["fields"]=fields
    result["instructions"]="X needs an additional sign-in step. Enter your existing X Chat PIN or verification code when requested."
   }
  }
 }
 w.Header().Set("Content-Type","application/json");_=json.NewEncoder(w).Encode(result)
}
func (d *Dashboard) desktopXInput(w http.ResponseWriter,r *http.Request){
 r.Body=http.MaxBytesReader(w,r.Body,8192)
 var input struct{Fields map[string]string `json:"fields"`}
 if json.NewDecoder(r.Body).Decode(&input)!=nil||len(input.Fields)==0||len(input.Fields)>8 {http.Error(w,"Invalid sign-in step.",400);return}
 p:=d.bridges.Get("x");if p==nil {http.Error(w,"X connector unavailable.",503);return}
 ctx,cancel:=context.WithTimeout(r.Context(),30*time.Second);defer cancel()
 st,err:=p.Login(ctx)
 if err!=nil||st==nil||st.Step==nil||st.Step.Type!="user_input"||st.Step.UserInput==nil {http.Error(w,"No sign-in input is pending.",409);return}
 allowed:=map[string]bool{};for _,field:=range st.Step.UserInput.Fields {allowed[field.ID]=true}
 for key,value:=range input.Fields {if !allowed[key]||len(value)>300 {http.Error(w,"Invalid sign-in field.",400);return}}
 if p.Submit(ctx,input.Fields)!=nil {http.Error(w,"X could not accept this sign-in step.",502);return}
 w.Header().Set("Content-Type","application/json");_,_=w.Write([]byte(`{"ok":true}`))
}
