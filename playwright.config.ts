import 'dotenv/config';
import { defineConfig, devices } from '@playwright/test';

const baseURL=process.env.TTL_HR_E2E_BASE_URL ?? 'http://127.0.0.1:3000';

export default defineConfig({
  testDir:'./tests/e2e',
  fullyParallel:false,
  workers:1,
  timeout:30_000,
  expect:{timeout:8_000},
  reporter:[['line']],
  outputDir:'artifacts/playwright',
  use:{baseURL,trace:'retain-on-failure',screenshot:'only-on-failure',video:'off'},
  projects:[
    {name:'desktop-chrome',use:{...devices['Desktop Chrome'],channel:'chrome',viewport:{width:1440,height:900}}},
    {name:'mobile-chrome',use:{...devices['Desktop Chrome'],channel:'chrome',viewport:{width:360,height:800},hasTouch:true,isMobile:true}},
  ],
});
