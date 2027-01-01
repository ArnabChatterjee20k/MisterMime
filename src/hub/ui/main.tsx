import { busWatcher, ownerSignIn, presenceWatcher } from "../../providers/active/browser";
import { deployedBackend } from "./deployed";
import { mount } from "./mount";

mount(deployedBackend({ busWatcher, presenceWatcher, ownerSignIn }));
