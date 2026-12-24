const modules = {
  requests: "/workplace/requests",
  sheets: "/timesheets/requests",
  leaves: "/leaves",
};

export async function loadApprovals(get, user) {
  const stages = {
    Manager: ["Pending", "HR_Approved"],
    HR: [],
    Admin: ["Pending", "HR_Approved"],
  };
  if (!Object.hasOwn(stages, user.role))
    throw new Error("Reviewer access required");
  try {
    const queue = await get("/workplace/approvals");
    if (!Object.keys(modules).every((key) => Array.isArray(queue?.[key]))) {
      throw new Error("Unexpected approval response");
    }
    return { ...queue, legacy: false };
  } catch (error) {
    // Older releases expose three scoped lists but no combined queue.
    if (error.response?.status !== 404) throw error;
  }
  const lists = await Promise.all(
    Object.entries(modules).map(async ([key, path]) => {
      const rows = await get(path);
      if (!Array.isArray(rows)) throw new Error("Unexpected approval list");
      const allowed = key === "leaves" ? stages[user.role] : ["Pending"];
      return [
        key,
        rows.filter((row) => {
          const employee = row.employeeId?._id || row.employeeId;
          return (
            employee &&
            String(employee) !== String(user.employeeId) &&
            allowed.includes(row.status)
          );
        }),
      ];
    }),
  );
  return { ...Object.fromEntries(lists), legacy: true };
}
