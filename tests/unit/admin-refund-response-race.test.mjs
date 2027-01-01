import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { listPagination } from '../../lib/admin/list-pagination.mjs';
import { loadTs } from '../helpers/payment-session-guard-harness.mjs';

function deferred() { let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}; }
test('actual refund loader ignores a slow old response after a fast filter switch',async()=>{
  const source=readFileSync(new URL('../../app/admin/refunds/page.tsx',import.meta.url),'utf8');
  const block=source.match(/const loadRefunds = useCallback\([\s\S]*?\}, \[channelFilter, debouncedQuery, status, page\]\);/)[0];
  const ref={current:0},abortRef={current:null},state={},pending=[];
  const build=new Function('useCallback','requestVersion','abortRef','setLoading','setError','setRefunds','setTotal','setRefundSummary','setSummaryUnavailable','channelFilter','debouncedQuery','status','page','pageSize','fetch','listPagination',block+'return loadRefunds;');
  const loader=(q,page)=>build(fn=>fn,ref,abortRef,v=>state.loading=v,v=>state.error=v,v=>state.rows=v,v=>state.total=v,v=>state.summary=v,v=>state.summaryUnavailable=v,'all',q,'all',page,50,async url=>{const d=deferred();pending.push({url,...d});return d.promise;},listPagination);
  const old=loader('old',1)();const latest=loader('new',2)();
  assert.match(pending[1].url,/page=2/);
  pending[1].resolve(Response.json({refunds:[{id:'new'}],total:101}));await latest;
  pending[0].resolve(Response.json({error:'OLD ERROR'},{status:500}));await old;
  assert.deepEqual(state,{loading:false,error:null,rows:[{id:'new'}],total:101});
  const empty=loader('empty',1)();pending[2].resolve(Response.json({refunds:[],total:0}));await empty;assert.deepEqual(state.rows,[]);assert.equal(state.total,0);
  const error=loader('error',1)();pending[3].resolve(Response.json({error:'SAFE ERROR'},{status:503}));await error;
  assert.equal(state.error,'SAFE ERROR');assert.equal(state.total,0);assert.equal(state.loading,false);
});
test('actual global inventory search returns import_status and no card content',async()=>{
  const search=loadTs('lib/admin/global-search.ts',{
    '@/lib/admin/display-labels':loadTs('lib/admin/display-labels.ts',{}),
    '@/lib/admin/guest-email':loadTs('lib/admin/guest-email.ts',{}),
    '@/lib/business/business-ids':{normalizeBusinessKeyword:v=>v,isUuid:()=>false,isLikelyBusinessNo:()=>false},
    '@/lib/security/postgrest-sanitize':loadTs('lib/security/postgrest-sanitize.ts',{}),
  });
  const c={from(table){const q={select(columns){if(table==='digital_inventory_batches')assert.equal(columns,'id,batch_no,batch_name,import_status,total_count,available_count,created_at');return q;},or(){return q;},not(){return q;},order(){return q;},limit(){return q;},in(){return q;},
    then(ok,bad){return Promise.resolve({data:table==='digital_inventory_batches'?[{id:'x',batch_no:'B_TEST',import_status:'completed',available_count:0,total_count:2}]:[],error:null}).then(ok,bad);}};return q;}};
  const result=await search.runAdminGlobalSearch(c,'B_TEST');const inventory=result.groups.find(g=>g.group==='inventory');
  assert.equal(inventory.results[0].status,'completed');assert.equal(inventory.results[0].subtitle,'可用 0 / 总计 2');assert.equal(inventory.error,undefined);
});

test('global search backfills guest checkout account profile for super admin without leaking synthetic guest email', async () => {
  const search = loadTs('lib/admin/global-search.ts', {
    '@/lib/admin/display-labels': loadTs('lib/admin/display-labels.ts', {}),
    '@/lib/admin/guest-email': loadTs('lib/admin/guest-email.ts', {}),
    '@/lib/business/business-ids': { normalizeBusinessKeyword: (v) => v, isUuid: () => false, isLikelyBusinessNo: () => false },
    '@/lib/security/postgrest-sanitize': loadTs('lib/security/postgrest-sanitize.ts', {}),
  });
  const guestUid = '9b971283-5bd6-4056-939c-ff13e2f09ebc';
  const mockOrders = [
    {
      id: 'ord-1',
      order_no: 'JL202701011733228573',
      user_id: guestUid,
      customer_email: 'russyuki57@gmail.com',
      total_amount: 23.8,
      currency: 'CNY',
      status: 'delivered',
      payment_status: 'paid',
      created_at: '2027-01-01T17:33:22.717553+00:00',
    },
  ];
  const mockGuestProfile = {
    id: guestUid,
    email: 'guest_2f999e7cc560f136_4b5c99868064@guest.jianlian.shop',
    display_name: null,
    role: 'user',
    balance: 0,
    account_status: 'active',
    risk_status: 'normal',
    created_at: '2027-01-01T17:33:17.75422+00:00',
  };
  let profileInCalled = false;
  const makeClient = () => ({
    from(table) {
      let mode = 'default';
      const q = {
        select() { return q; },
        or() { return q; },
        not() { return q; },
        order() { return q; },
        limit() { return q; },
        in(col, values) {
          if (table === 'profiles' && col === 'id' && values.includes(guestUid)) {
            profileInCalled = true;
            mode = 'profile_in';
          }
          return q;
        },
        then(ok, bad) {
          let data = [];
          if (table === 'orders') data = mockOrders;
          else if (table === 'profiles' && mode === 'profile_in') data = [mockGuestProfile];
          return Promise.resolve({ data, error: null }).then(ok, bad);
        },
      };
      return q;
    },
  });

  const superResult = await search.runAdminGlobalSearch(makeClient(), 'russyuki57@gmail.com', { isSuperAdmin: true });
  assert.equal(profileInCalled, true);
  assert.equal(superResult.groups[0].group, 'users');
  const userItem = superResult.groups[0].results[0];
  assert.equal(userItem.title, 'rus***@gmail.com');
  assert.equal(userItem.roleLabel, '游客账号');
  assert.equal(userItem.amountLabel, '余额 ¥0.00');
  assert.equal(userItem.ordersHref, '/admin/orders?search=russyuki57%40gmail.com');
  assert.equal(userItem.href, `/admin/users/${guestUid}`);
  assert.equal(userItem.exact, true);
  assert.doesNotMatch(JSON.stringify(superResult), /@guest\.jianlian\.shop/i);

  profileInCalled = false;
  const nonSuperResult = await search.runAdminGlobalSearch(makeClient(), 'russyuki57@gmail.com', { isSuperAdmin: false });
  assert.equal(profileInCalled, false);
  assert.equal(nonSuperResult.groups.some((g) => g.group === 'users'), false);
});
