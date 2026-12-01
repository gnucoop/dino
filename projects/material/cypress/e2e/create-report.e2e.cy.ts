describe('dino-create-report', () => {
  // The fake data gets new schema ids at every seeding, so the create page is reached from the
  // reports list rather than from a fixed URL.
  beforeEach(() => {
    cy.visit('/reports');
    cy.get('.dino-collect-card').should('exist').first().click();
    cy.get('dino-list').should('exist');
  });

  it('should enter a create report page', () => {
    cy.get('button[toolbarActions]').contains('mat-icon', 'add').click();
    cy.get('dino-create-report').should('exist');
    cy.url().should('contain', 'create').should('contain', 'report');
  });
});
