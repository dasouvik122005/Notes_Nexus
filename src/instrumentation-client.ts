import { initBotId } from 'botid/client/core';

initBotId({
  protect: [
    { path: '/api/upload', method: 'POST' },
    { path: '/api/cloudinary/sign', method: 'POST' },
    { path: '/api/community/register', method: 'POST' },
    { path: '/api/community/edit', method: 'PUT' },
    { path: '/api/marketplace/create', method: 'POST' },
    { path: '/api/marketplace/mark-sold', method: 'POST' },
    { path: '/api/materials/*/rate', method: 'POST' },
    { path: '/api/admin/action', method: 'POST' },
    { path: '/api/admin/seo-citations', method: 'POST' },
  ],
});
