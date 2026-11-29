package com.oc2.core.capability;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.oc2.capabilities.assistant.connections.*;
import com.oc2.capabilities.assistant.registration.*;
import com.oc2.capabilities.domain.*;
import com.oc2.capabilities.domain.connections.*;
import com.oc2.core.registry.ActiveSwitchPolicy;
import com.oc2.capabilities.gateways.registration.InstalledRemoteRegistrationContracts;
import com.oc2.capabilities.gateways.remote.dify.DifyWorkflowRemoteAgentAdapter;
import com.oc2.assistants.assistant.*;
import com.oc2.assistants.domain.AssistantDraft;
import com.oc2.core.identity.PrincipalContext;
import com.oc2.core.registry.CapabilityType;
import com.oc2.intent.domain.IntentImplementation;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;

class WorkflowStopPreview {
  static final UUID TENANT = UUID.fromString("a2236be2-f730-4f89-ac4b-0fa6e6e57203");
  static final String CAPABILITY = "agent.workflow_stop_preview";
  public static void main(String[] args) {
    boolean seed = "seed".equals(args[0]);
    if ("serve".equals(args[0])) { com.oc2.core.Oc2Assistant.run(Arrays.copyOfRange(args,1,args.length)); return; }
    try (var context = com.oc2.core.Oc2Assistant.run(Arrays.copyOfRange(args,1,args.length))) {
      var jdbc=context.getBean(JdbcTemplate.class);
      var platform=owner(jdbc,"platform_admin",false);
      var admin=owner(jdbc,"tenant_admin",false);
      if (seed) {
        owner(jdbc,"member",true);
        var registrations=context.getBean(ServiceRegistrations.class);
        var option=InstalledRemoteRegistrationContracts.option(new DifyWorkflowRemoteAgentAdapter(new ObjectMapper())).orElseThrow();
        var defaults=ServiceContract.blank();
        var contract=new ServiceContract(new ServiceContract.Basics(CAPABILITY,"Contract Review","Synthetic workflow for Chat verification","Preview","1.0.0",CapabilityType.AGENT),option.execution(),option.interaction(),new ServiceContract.Composition(true,Set.of()),defaults.handler(),Set.of(TENANT),new ServiceIntentMetadata(List.of("review a contract"),List.of(),"",List.of(),ActiveSwitchPolicy.DETERMINISTIC_ONLY));
        var prior=jdbc.query("select id from service_registration where logical_id=?", (rs,n)->rs.getObject(1,UUID.class), CAPABILITY);
        var registration=prior.isEmpty() ? registrations.create(platform,ServiceRegistration.Kind.CAPABILITY,contract).registration()
            : registrations.save(platform,prior.getFirst(),registrations.get(platform,prior.getFirst()).registration().revision(),contract).registration();
        var id=registration.id();
        var report=registrations.validate(platform,id);
        if (!report.issues().isEmpty()) throw new IllegalStateException(report.issues().toString());
        var revision=registration.revision();
        registrations.submit(platform,id,revision);registrations.review(platform,id,revision+1);registrations.release(platform,id,revision+2,true);
        var store=context.getBean(CapabilityConfigurationStore.class);
        new RegistrationRuntimeAdoption(jdbc,store,context.getBean(PlatformTransactionManager.class)).adopt(id,store.current().contentHash(),true);
        System.out.println("WORKFLOW_PREVIEW_REGISTRATION_READY");
      } else {
        var id=jdbc.queryForObject("select id from service_registration where logical_id=? and state='RELEASED'",UUID.class,CAPABILITY);
        var governance=context.getBean(ServiceRegistrationGovernance.class);
        if (governance.grant(platform,id,TENANT).grant().revision()==0) governance.changeGrant(platform,id,TENANT,0,true,true);
        var connections=context.getBean(TenantConnections.class);
        var connection=connections.create(admin,new TenantConnection.Change("Synthetic streaming review","workflow-stop",true,true)).connection();
        context.getBean(TenantServiceBindings.class).save(admin,CAPABILITY,0,new TenantServiceBinding.Change(connection.id(),connection.revision(),"synthetic-preview",true,true));
        var workspaces=context.getBean(AssistantWorkspaces.class);
        var workspace=workspaces.create(admin,new AssistantDraft("Workflow Review","Synthetic contract review","bot","en",true,Set.of(CAPABILITY),IntentImplementation.INTENT_ENGINE,CAPABILITY)).workspace();
        context.getBean(AssistantSecurity.class).save(admin,workspace.number(),1,new AssistantSecurity.Input(true,Set.of(),Set.of(),Set.of("member")),true);
        workspaces.apply(admin,workspace.number(),1,true);
        System.out.println("WORKFLOW_PREVIEW_ASSISTANT="+workspace.number());
        Thread.currentThread().join();
      }
    } catch (InterruptedException end) { Thread.currentThread().interrupt(); }
  }
  static PrincipalContext owner(JdbcTemplate jdbc,String role,boolean chat) {
    var ids=jdbc.query("select a.id from iam_users u join iam_user_accounts a on a.user_id=u.id where a.tenant_id=? and u.display_name=?",
        (rs,n)->rs.getObject(1,UUID.class),TENANT,"Synthetic Workflow "+role);
    UUID id;
    if (ids.isEmpty()) {
      UUID user=UUID.randomUUID();
      id=UUID.randomUUID();
      jdbc.update("insert into iam_users(id,display_name,status,predefined) values (?,?,'ACTIVE',false)",user,"Synthetic Workflow "+role);
      jdbc.update("insert into iam_user_accounts(id,tenant_id,user_id,status) values (?,?,?,'ACTIVE')",id,TENANT,user);
      if ("platform_admin".equals(role)) jdbc.update("insert into iam_platform_role_grants(id,user_id,role_code) values (?,?,?)",UUID.randomUUID(),user,role);
      else jdbc.update("insert into iam_scoped_role_grants(id,tenant_id,user_account_id,role_code,scope_type) values (?,?,?,?,'TENANT')",UUID.randomUUID(),TENANT,id,role);
      if (chat) jdbc.update("insert into iam_identities(id,user_account_id,identity_type,issuer,subject,status) values (?,?,'OIDC','workflow:preview','browser-member','ACTIVE')",UUID.randomUUID(),id);
    } else id=ids.getFirst();
    return new PrincipalContext(id,TENANT,"synthetic:workflow-preview",role);
  }
}
