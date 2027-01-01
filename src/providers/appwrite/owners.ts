import { Account, Client, ID, Query } from "node-appwrite";
import type { OwnerAdmin, OwnerCheck } from "../../core/owners";
import { APPWRITE, type SignInData } from "./grants";
import { OWNER_LABEL } from "./records";
import type { AppwriteProject, AppwriteServer } from "./server";

// People sign in to the dashboard with their account in the Appwrite project, and send its JWT.
export const appwriteOwnerCheck = ({ endpoint, hubEndpoint, projectId }: Pick<AppwriteProject, "endpoint" | "hubEndpoint" | "projectId">): OwnerCheck => ({
  signInGrant() {
    const data: SignInData = { endpoint, projectId };
    return { provider: APPWRITE, data };
  },
  async isOwner(jwt) {
    const client = new Client().setEndpoint(hubEndpoint).setProject(projectId).setJWT(jwt);
    const user = await new Account(client).get().catch(() => null);
    return user?.labels.includes(OWNER_LABEL) ?? false;
  },
});

// Owners are ordinary users of the project with OWNER_LABEL. A new owner gets an account with the given
// password; an existing user just gains the label.
export const appwriteOwnerAdmin = (server: AppwriteServer): OwnerAdmin => {
  const find = async (email: string) =>
    (await server.users.list({ queries: [Query.equal("email", [email]), Query.limit(1)] })).users[0];
  return {
    async add(email, password) {
      const existing = await find(email);
      const user = existing ?? (await server.users.create({ userId: ID.unique(), email, password: await password() }));
      if (!user.labels.includes(OWNER_LABEL)) {
        await server.users.updateLabels({ userId: user.$id, labels: [...user.labels, OWNER_LABEL] });
      }
      return { created: !existing };
    },
    async remove(email) {
      const user = await find(email);
      if (!user?.labels.includes(OWNER_LABEL)) return false;
      await server.users.updateLabels({ userId: user.$id, labels: user.labels.filter((label) => label !== OWNER_LABEL) });
      return true;
    },
    async list() {
      const { users } = await server.users.list({ queries: [Query.contains("labels", [OWNER_LABEL]), Query.limit(100)] });
      return users.map((user) => user.email);
    },
  };
};
