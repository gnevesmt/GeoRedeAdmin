import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {renderAudit,showUserDetails,showDeviceDetails} from '../access-view.js';
import {installHelp} from '../help.js';

function fixture(role,permissions){
 const {document,window}=parseHTML(fs.readFileSync(new URL('../index.html',import.meta.url),'utf8'));
 window.GEOREDE_CONFIG={};window.location={reload(){}};
 document.querySelector('#editor').showModal=function(){this.setAttribute('open','');};
 for(const form of document.querySelectorAll('form'))Object.defineProperty(form,'elements',{value:new Proxy({}, {get:(_,name)=>form.querySelector(`[name="${String(name)}"]`)})});
 let source=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8').replace("import {createReleasePanel} from './releases.js';",'const createReleasePanel=()=>({setAccess(){}});');
 source=source.replace(/^import .*?;$/gm,'');
 const context=vm.createContext({document,window,URL,console,crypto,createOfficePanel:()=>({render(){}}),renderAudit,showUserDetails,showDeviceDetails,installHelp,location:window.location});
 vm.runInContext(source+`;role=${JSON.stringify(role)};org='org';data=${JSON.stringify({permissions,users:[],branches:[{id:'branch',active:true,name:'Filial',used:0,mobile_limit:10}],permission_profiles:[{id:'profile',name:'Consulta',level:2,active:true,permissions}],rules:{},devices:[]})};applyPermissions();this.testApi={userEditor,profileEditor};`,context,{timeout:2000});
 return {document,api:{userEditor:u=>vm.runInContext('testApi.userEditor('+JSON.stringify(u)+')',context,{timeout:2000}),profileEditor:()=>vm.runInContext('testApi.profileEditor()',context,{timeout:2000})}};
}
test('consultation profile sees users but cannot edit or reset passwords',()=>{
 const {document}=fixture('client_admin',{users:{view:true,edit:false},branches:{view:false,edit:false}});
 assert.equal(document.querySelector('[data-tab=users]').hidden,false);
 assert.equal(document.querySelector('#newUser').disabled,true);
 assert.equal(document.querySelector('[data-tab=devices]').hidden,true);
 assert.equal(document.querySelector('[data-tab=profiles]').hidden,true);
});
test('master can manage profiles regardless of delegated permissions',()=>{
 const {document}=fixture('master',{});
 assert.equal(document.querySelector('[data-tab=profiles]').hidden,false);
 assert.equal(document.querySelector('#newProfile').hidden,false);
 assert.equal(document.querySelector('#newUser').disabled,false);
});
test('existing user has independent platform checkboxes and a profile selector',()=>{
 const {document,api}=fixture('master',{});
 api.userEditor({user_id:'existing',username:'existing',full_name:'Existing',role:'member',branch_id:'branch',mobile_allowed:true,desktop_allowed:true,permission_profile_id:'profile',active:true});
 assert.ok(document.querySelector('[name=mobile_allowed]').hasAttribute('checked'));
 assert.ok(document.querySelector('[name=desktop_allowed]').hasAttribute('checked'));
 assert.ok(document.querySelector('[name=permission_profile_id]'));
 assert.equal(document.querySelector('#editor [name=password]'),null);
});
test('profile matrix covers each operational area with separate view/edit controls',()=>{
 const {document,api}=fixture('master',{});api.profileEditor();
 for(const area of ['users','branches','devices','rules','profiles']){
  assert.ok(document.querySelector(`[name=${area}_view]`));assert.ok(document.querySelector(`[name=${area}_edit]`));
 }
 assert.equal(document.querySelector('[name=level]').getAttribute('max'),'99');
});
