<script setup lang="ts">
import { ref } from 'vue';
import { api } from '../lib/http';
import { name, urlPage } from '../lib/pages';
import Banner from './Banner.vue';
import MarkdownEditor from './MarkdownEditor.vue';
import PageHeader from './PageHeader.vue';

const path = urlPage(location.pathname);
const content = ref<string>();
const error = ref('');

api
  .shared(path, new URLSearchParams(location.search).get('share') ?? '')
  .then((page) => {
    content.value = page.content;
    document.title = name(path);
  })
  .catch(() => {
    error.value = 'This link is invalid or no longer shared.';
  });
</script>

<template>
  <main class="shared">
    <PageHeader :path="path" readonly />
    <Banner v-if="error" error>{{ error }}</Banner>
    <div v-if="content !== undefined" class="scroll">
      <MarkdownEditor :content="content" readonly />
    </div>
  </main>
</template>

<style scoped>
.shared {
  display: flex;
  flex-direction: column;
  height: 100dvh;
}

.scroll {
  flex: 1;
  overflow: auto;
  /* keep the editor centered like the header despite the scrollbar */
  scrollbar-gutter: stable both-edges;
}
</style>
