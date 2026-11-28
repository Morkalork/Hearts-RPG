import './ui/style.css';
import { App } from './ui/app';

const root = document.getElementById('app');
if (root === null) {
  throw new Error('Missing #app element');
}
const app = new App(root);
app.render();
